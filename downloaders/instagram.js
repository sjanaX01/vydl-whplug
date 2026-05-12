/**
 * instagram-downloader.js
 *
 * Unified Instagram downloader — handles BOTH photos and videos.
 * Auto-detects content type and returns the appropriate file object.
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
 * Strip invisible Unicode chars that WhatsApp and other messaging apps
 * inject into message text (zero-width spaces, RTL/LTR marks, etc.).
 */
function stripInvisibleChars(str) {
    return str.replace(/[\u200B-\u200F\u202A-\u202E\uFEFF\u00AD\u2060\u061C\u2066-\u2069\u200D]/g, '');
}

/**
 * Pulls the shortcode out of any Instagram reel/post URL.
 * Handles messy URLs from WhatsApp (invisible chars, query params, etc.)
 *
 * e.g. https://www.instagram.com/reel/ABC123xyz/ → "ABC123xyz"
 *      https://www.instagram.com/p/ABC123xyz/    → "ABC123xyz"
 *      https://www.instagram.com/reel/ABC123xyz/?igsh=... → "ABC123xyz"
 */
function extractShortcode(url) {
    // 1. Clean invisible characters first
    const cleanUrl = stripInvisibleChars(url).trim();
    console.log(`[Instagram] Extracting shortcode from: ${cleanUrl}`);

    // 2. Try with proper URL parsing first
    try {
        const parsed = new URL(cleanUrl);
        // pathname e.g. "/reel/DYC4iEXjYDY/" or "/p/ABC123/"
        const parts  = parsed.pathname.replace(/^\/|\/$/g, '').split('/');
        console.log(`[Instagram] URL path parts: ${JSON.stringify(parts)}`);

        // Direct match: /reel/CODE or /p/CODE
        if (parts.length > 1 && ['p', 'reel', 'reels', 'tv'].includes(parts[0])) {
            return parts[1];
        }

        // Some URLs may have a username prefix: /username/reel/CODE
        if (parts.length > 2 && ['p', 'reel', 'reels', 'tv'].includes(parts[1])) {
            return parts[2];
        }
    } catch (e) {
        console.log(`[Instagram] URL parse failed: ${e.message}, trying regex fallback`);
    }

    // 3. Regex fallback — works even if URL parsing fails
    const match = cleanUrl.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (match) return match[1];

    // 4. Last resort — try to find anything that looks like a shortcode in the raw input
    const rawMatch = url.match(/\/(?:p|reel|reels|tv)\/([A-Za-z0-9_-]+)/);
    if (rawMatch) return rawMatch[1];

    return null;
}

// ─── STEP 2: FETCH POST METADATA VIA GRAPHQL ─────────────────────────────────

async function getPostData(shortcode) {
    // 2a. Hit the homepage to grab the LSD token (anti-CSRF)
    const homeResp = await request('https://www.instagram.com/', {
        method : 'GET',
        headers: {
            'User-Agent': BASE_HEADERS['User-Agent'],
            'Accept'    : 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        },
    });

    const lsdMatch = homeResp.text().match(/"LSD",\[\],\{\"token\":\"([^\"]+)\"\}/);
    const lsdToken = lsdMatch ? lsdMatch[1] : 'AVqbxe3J_YA'; // fallback

    // 2b. Build the GraphQL payload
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

    if (!media) {
        throw new Error('Media not found. Post may be private or deleted.');
    }

    // ─── AUTO-DETECT: VIDEO OR IMAGE ─────────────────────────────────────────
    const isVideo = media.is_video === true;

    let downloadUrl;
    let contentType;
    let extension;

    if (isVideo) {
        // ─── VIDEO: Pick highest-resolution version ──────────────────────────
        const versions = media.video_versions ?? [];
        if (versions.length > 0) {
            const best = versions.reduce((a, b) =>
                (a.width * a.height) >= (b.width * b.height) ? a : b
            );
            downloadUrl = best.url;
        } else {
            downloadUrl = media.video_url;
        }
        contentType = 'video/mp4';
        extension   = 'mp4';

        if (!downloadUrl) {
            throw new Error('No video URL found in GraphQL response.');
        }
    } else {
        // ─── IMAGE: Get display URL ──────────────────────────────────────────
        downloadUrl = media.display_url || media.display_src;
        contentType = 'image/jpeg'; // default, will verify from headers during download
        extension   = 'jpg';        // default, will verify from headers during download

        if (!downloadUrl) {
            throw new Error('No image URL found in GraphQL response.');
        }
    }

    return {
        downloadUrl,
        contentType,
        extension,
        isVideo,
        title    : media.edge_media_to_caption?.edges?.[0]?.node?.text ?? '',
        username : media.owner?.username ?? 'unknown',
        viewCount: media.video_view_count ?? 0,
        duration : media.video_duration ?? 0,
        width    : media.dimensions?.width ?? 0,
        height   : media.dimensions?.height ?? 0,
        thumbnail: media.thumbnail_src ?? '',
        shortcode,
    };
}

// ─── STEP 3: DOWNLOAD FILE TO A TEMP FILE ────────────────────────────────────

function downloadToFile(downloadUrl, destPath, isVideo = true) {
    return new Promise((resolve, reject) => {
        const parsed  = new URL(downloadUrl);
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
                return downloadToFile(res.headers.location, destPath, isVideo)
                    .then(resolve).catch(reject);
            }

            if (res.statusCode !== 200) {
                return reject(new Error(`Download failed: HTTP ${res.statusCode}`));
            }

            const total      = parseInt(res.headers['content-length'] ?? '0', 10);
            let   downloaded = 0;
            const file       = fs.createWriteStream(destPath);

            // For images, detect actual content type from response headers
            let detectedContentType = res.headers['content-type'] || '';
            let detectedExtension   = null;

            if (!isVideo && detectedContentType) {
                if (detectedContentType.includes('jpeg') || detectedContentType.includes('jpg')) {
                    detectedExtension = 'jpg';
                } else if (detectedContentType.includes('png')) {
                    detectedExtension = 'png';
                } else if (detectedContentType.includes('webp')) {
                    detectedExtension = 'webp';
                }
            }

            res.on('data', (chunk) => {
                downloaded += chunk.length;
                if (total > 0 && isVideo) {
                    // Progress bar for videos (images are usually fast)
                    const pct    = ((downloaded / total) * 100).toFixed(1);
                    const filled = Math.floor(30 * downloaded / total);
                    const bar    = '█'.repeat(filled) + '░'.repeat(30 - filled);
                    process.stdout.write(`\r[${bar}] ${pct}% (${Math.floor(downloaded / 1024)}KB / ${Math.floor(total / 1024)}KB)`);
                }
            });

            res.pipe(file);
            file.on('finish', () => {
                if (isVideo) process.stdout.write('\n');
                file.close(() => resolve({ destPath, detectedContentType, detectedExtension }));
            });
            file.on('error', reject);
        });

        req.on('error', reject);
        req.end();
    });
}

/**
 * Unified downloader: URL → shortcode → GraphQL → auto-detect → download → return file object
 *
 * Automatically detects whether the Instagram post is a photo or video and
 * returns the appropriate file object with buffer, mimetype, filename, and metadata.
 *
 * @param {string} url  Instagram post URL (photo or video/reel)
 * @returns {Promise<{ buffer: Buffer, mimetype: string, filename: string, meta: object }>}
 */
async function downloadInstagramMedia(url) {
    const shortcode = extractShortcode(url);
    if (!shortcode) throw new Error(`Could not extract shortcode from URL: ${url}`);

    console.log(`[Instagram] Shortcode: ${shortcode}`);

    const meta    = await getPostData(shortcode);
    const isVideo = meta.isVideo;

    console.log(`[Instagram] Type: ${isVideo ? 'VIDEO' : 'IMAGE'}`);
    console.log(`[Instagram] Downloading: ${meta.downloadUrl.slice(0, 80)}...`);

    const tmpPath = path.join(os.tmpdir(), `ig_${shortcode}_${Date.now()}.${meta.extension}`);

    const { detectedContentType, detectedExtension } = await downloadToFile(
        meta.downloadUrl, tmpPath, isVideo
    );

    // For images: use detected extension/content-type from HTTP headers if available
    const finalExtension   = detectedExtension || meta.extension;
    const finalContentType = detectedContentType || meta.contentType;

    const buffer = fs.readFileSync(tmpPath);
    fs.unlinkSync(tmpPath); // cleanup temp file

    console.log(`[Instagram] Done — ${Math.floor(buffer.length / 1024)} KB (${finalContentType})`);

    return {
        buffer,
        mimetype: finalContentType,
        filename: `${shortcode}.${finalExtension}`,
        meta: {
            ...meta,
            fileSize: buffer.length,
        },
    };
}


// ─── EXPORTS ─────────────────────────────────────────────────────────────────

module.exports = {
    downloadInstagramMedia,
    extractShortcode,
    getPostData,
};

// ─── CLI / STANDALONE TEST ───────────────────────────────────────────────────

// if (require.main === module) {
//     const targetUrl = process.argv[2];
//     if (!targetUrl) {
//         console.log('Usage: node instagram-downloader.js <instagram_url>');
//         console.log('Example: node instagram-downloader.js "https://www.instagram.com/p/DYMXYF1iEnF/"');
//         console.log('         node instagram-downloader.js "https://www.instagram.com/reel/DVagywjAbjl/"');
//         process.exit(1);
//     }

//     (async () => {
//         try {
//             const result = await downloadInstagramMedia(targetUrl);

//             console.log('\n=== DOWNLOAD RESULT ===');
//             console.log(`Filename: ${result.filename}`);
//             console.log(`Mimetype: ${result.mimetype}`);
//             console.log(`Size:     ${(result.meta.fileSize / 1024).toFixed(1)} KB`);
//             console.log(`Type:     ${result.meta.isVideo ? 'Video' : 'Image'}`);
//             console.log(`User:     ${result.meta.username}`);
//             console.log(`Title:    ${result.meta.title.slice(0, 60)}${result.meta.title.length > 60 ? '...' : ''}`);

//             // Save to file for testing
//             const outPath = path.join(process.cwd(), result.filename);
//             fs.writeFileSync(outPath, result.buffer);
//             console.log(`\n✓ Saved to: ${outPath}`);
//         } catch (err) {
//             console.error('\n✗ Error:', err.message);
//             process.exit(1);
//         }
//     })();
// }