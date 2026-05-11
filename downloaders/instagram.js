/**
 * downloaders/instagram.js
 *
 * Direct JS port of the Python Instagram downloader.
 * Uses Instagram's internal GraphQL API — no yt-dlp, no third-party deps.
 *
 * ⚠️  doc_id "10015901848480474" changes every 2-4 weeks.
 *     If downloads suddenly break, grab a fresh one from:
 *     DevTools → Network → graphql request → Payload → doc_id
 */

const https = require('https');
const http  = require('http');
const fs    = require('fs');
const path  = require('path');
const os    = require('os');
const { URL, URLSearchParams } = require('url');

// ─── CONFIGURATION ───────────────────────────────────────────────────────────

const X_IG_APP_ID = '936619743392459';
const DOC_ID      = '10015901848480474'; // ← update this if API breaks

const BASE_HEADERS = {
    'User-Agent'     : 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36',
    'Accept'         : '*/*',
    'Accept-Language': 'en-US,en;q=0.9',
    'X-IG-App-ID'   : X_IG_APP_ID,
    'X-Requested-With': 'XMLHttpRequest',
    'Origin'         : 'https://www.instagram.com',
    'Referer'        : 'https://www.instagram.com/',
    'Sec-Fetch-Dest' : 'empty',
    'Sec-Fetch-Mode' : 'cors',
    'Sec-Fetch-Site' : 'same-origin',
};

// ─── HELPERS ─────────────────────────────────────────────────────────────────

/**
 * Minimal fetch wrapper — uses Node's built-in http/https, no node-fetch needed.
 * Returns { status, headers, text(), json() }
 */
function request(urlStr, { method = 'GET', headers = {}, body = null } = {}) {
    return new Promise((resolve, reject) => {
        const parsed  = new URL(urlStr);
        const lib     = parsed.protocol === 'https:' ? https : http;
        const options = {
            hostname : parsed.hostname,
            port     : parsed.port || (parsed.protocol === 'https:' ? 443 : 80),
            path     : parsed.pathname + parsed.search,
            method,
            headers  : {
                ...headers,
                ...(body ? { 'Content-Length': Buffer.byteLength(body) } : {}),
            },
        };

        const req = lib.request(options, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const raw = Buffer.concat(chunks).toString('utf8');
                resolve({
                    status  : res.statusCode,
                    headers : res.headers,
                    text    : () => raw,
                    json    : () => JSON.parse(raw),
                });
            });
        });

        req.on('error', reject);
        if (body) req.write(body);
        req.end();
    });
}

// ─── STEP 1: EXTRACT SHORTCODE FROM URL ──────────────────────────────────────

/**
 * Pulls the shortcode out of any Instagram reel/post URL.
 * e.g. https://www.instagram.com/reel/ABC123xyz/ → "ABC123xyz"
 */
function extractShortcode(url) {
    try {
        const parsed = new URL(url);
        const parts  = parsed.pathname.replace(/^\/|\/$/g, '').split('/');

        if (parts.length > 1 && ['p', 'reel', 'reels', 'tv'].includes(parts[0])) {
            return parts[1];
        }
    } catch (_) { /* bad URL */ }

    const match = url.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    return match ? match[1] : null;
}

// ─── STEP 2: FETCH REEL METADATA VIA GRAPHQL ─────────────────────────────────

async function getReelData(shortcode) {
    // 2a. Hit the homepage to grab the LSD token (anti-CSRF)
    const homeResp = await request('https://www.instagram.com/', {
        method : 'GET',
        headers: {
            'User-Agent': BASE_HEADERS['User-Agent'],
            'Accept'    : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
    });

    const lsdMatch = homeResp.text().match(/"LSD",\[\],\{"token":"([^"]+)"\}/);
    const lsdToken = lsdMatch ? lsdMatch[1] : 'AVqbxe3J_YA'; // fallback

    // 2b. Build the GraphQL payload (same as Python's urllib.parse.quote dance)
    const params = new URLSearchParams({
        variables: JSON.stringify({ shortcode }),
        doc_id   : DOC_ID,
        lsd      : lsdToken,
    });
    const payload = params.toString();

    const gqlHeaders = {
        'User-Agent'  : BASE_HEADERS['User-Agent'],
        'X-IG-App-ID' : X_IG_APP_ID,
        'X-FB-LSD'    : lsdToken,
        'X-ASBD-ID'   : '129477',
        'Sec-Fetch-Site': 'same-origin',
        'Content-Type': 'application/x-www-form-urlencoded',
        'Referer'     : 'https://www.instagram.com/',
    };

    const gqlResp = await request('https://www.instagram.com/api/graphql', {
        method : 'POST',
        headers: gqlHeaders,
        body   : payload,
    });

    if (gqlResp.status !== 200) {
        throw new Error(`Instagram GraphQL returned HTTP ${gqlResp.status}`);
    }

    const data  = gqlResp.json();
    const media = data?.data?.xdt_shortcode_media;

    if (!media)          throw new Error('Media not found. Post may be private or deleted.');
    if (!media.is_video) throw new Error('This Instagram post is not a video/reel.');

    // Pick highest-resolution version (same logic as Python's max(..., key=...))
    let videoUrl;
    const versions = media.video_versions ?? [];
    if (versions.length > 0) {
        const best = versions.reduce((a, b) =>
            (a.width * a.height) >= (b.width * b.height) ? a : b
        );
        videoUrl = best.url;
    } else {
        videoUrl = media.video_url;
    }

    if (!videoUrl) throw new Error('No video URL found in GraphQL response.');

    return {
        videoUrl,
        title    : media.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
        username : media.owner?.username ?? 'unknown',
        viewCount: media.video_view_count ?? 0,
        duration : media.video_duration  ?? 0,
        width    : media.dimensions?.width  ?? 0,
        height   : media.dimensions?.height ?? 0,
        thumbnail: media.thumbnail_src ?? '',
        shortcode,
    };
}

// ─── STEP 3: DOWNLOAD VIDEO TO A TEMP FILE ───────────────────────────────────

function downloadToFile(videoUrl, destPath) {
    return new Promise((resolve, reject) => {
        const parsed  = new URL(videoUrl);
        const lib     = parsed.protocol === 'https:' ? https : http;

        const options = {
            hostname: parsed.hostname,
            path    : parsed.pathname + parsed.search,
            method  : 'GET',
            headers : { 'Referer': 'https://www.instagram.com/' },
        };

        const req = lib.request(options, (res) => {
            // Follow redirects (Instagram CDN sometimes redirects)
            if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
                return downloadToFile(res.headers.location, destPath)
                    .then(resolve).catch(reject);
            }

            if (res.statusCode !== 200) {
                return reject(new Error(`Video download failed: HTTP ${res.statusCode}`));
            }

            const total      = parseInt(res.headers['content-length'] ?? '0', 10);
            let   downloaded = 0;
            const file       = fs.createWriteStream(destPath);

            res.on('data', (chunk) => {
                downloaded += chunk.length;
                if (total > 0) {
                    const pct    = ((downloaded / total) * 100).toFixed(1);
                    const filled = Math.floor(30 * downloaded / total);
                    const bar    = '█'.repeat(filled) + '░'.repeat(30 - filled);
                    process.stdout.write(`\r[${bar}] ${pct}% (${Math.floor(downloaded / 1024)}KB / ${Math.floor(total / 1024)}KB)`);
                }
            });

            res.pipe(file);
            file.on('finish', () => {
                process.stdout.write('\n');
                file.close(() => resolve(destPath));
            });
            file.on('error', reject);
        });

        req.on('error', reject);
        req.end();
    });
}

// ─── PUBLIC API (called by downloader.js) ────────────────────────────────────

/**
 * Full pipeline: URL → shortcode → GraphQL → download → return Buffer
 *
 * @param {string} url  Instagram reel/post URL
 * @returns {Promise<{ buffer: Buffer, mimetype: string, filename: string, meta: object }>}
 */
async function downloadInstagramReel(url) {
    const shortcode = extractShortcode(url);
    if (!shortcode) throw new Error(`Could not extract shortcode from URL: ${url}`);

    console.log(`[Instagram] Shortcode: ${shortcode}`);

    const meta    = await getReelData(shortcode);
    const tmpPath = path.join(os.tmpdir(), `ig_${shortcode}_${Date.now()}.mp4`);

    console.log(`[Instagram] Downloading: ${meta.videoUrl.slice(0, 80)}...`);
    await downloadToFile(meta.videoUrl, tmpPath);

    const buffer = fs.readFileSync(tmpPath);
    fs.unlinkSync(tmpPath); // cleanup temp file

    console.log(`[Instagram] Done — ${Math.floor(buffer.length / 1024)} KB`);

    return {
        buffer,
        mimetype: 'video/mp4',
        filename: `${shortcode}.mp4`,
        meta,
    };
}

module.exports = { downloadInstagramReel, extractShortcode };

// async function test() {
//     try {
//         const result = await downloadInstagramReel(
//             "https://www.instagram.com/reels/DVagywjAbjl/"
//         );

//         console.log(result);

//         // save file
//         require('fs').writeFileSync(result.filename, result.buffer);

//         console.log("Video downloaded");
//     } catch (err) {
//         console.error(err);
//     }
// }

// test();