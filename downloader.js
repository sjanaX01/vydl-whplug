const { downloadInstagramReel } = require('./downloaders/instagram');


// ─── URL PATTERNS ─────────────────────────────────────────────────────────────

const PLATFORM_PATTERNS = {
    instagram: [
        /instagram\.com\/(reels?|p|tv)\/[\w-]+/i,
        /instagr\.am\/p\/[\w-]+/i,
    ],
 
    // Add more platforms here as you build them:
    facebook: [
        /facebook\.com\/(reel|watch|videos?)\/[\w-]+/i,
        /fb\.watch\/[\w-]+/i,
    ],
    youtube: [
        /youtube\.com\/shorts\/[\w-]+/i,
        /youtu\.be\/[\w-]+/i,
    ],
    tiktok: [
        /tiktok\.com\/@[\w.]+\/video\/\d+/i,
        /vm\.tiktok\.com\/[\w-]+/i,
    ],
    x: [
        /twitter\.com\/\w+\/status\/\d+/i,
        /x\.com\/\w+\/status\/\d+/i,
    ],
    snapchat: [
        /snapchat\.com\/spotlight\/[\w-]+/i,
    ],
};
 
/**
 * Returns the platform name if the text contains a known reel URL, else null.
 * @param {string} text
 * @returns {'instagram' | 'facebook' | 'youtube' | 'tiktok' | 'x' | 'snapchat' | null}
 */
function detectPlatform(text) {
    for (const [platform, patterns] of Object.entries(PLATFORM_PATTERNS)) {
        if (patterns.some((p) => p.test(text))) return platform;
    }
    return null;
}
 
/**
 * Convenience boolean — does this message contain ANY supported reel URL?
 * Used by index.js to decide whether to even try.
 * @param {string} text
 */
function isReelURL(text) {
    return detectPlatform(text) !== null;
}
 
/**
 * Extracts the first raw URL from a message body.
 * @param {string} text
 * @returns {string|null}
 */
function extractURL(text) {
    const match = text.match(/(https?:\/\/[^\s]+)/);
    return match ? match[1] : null;
}
 

// ─── DOWNLOAD PLACEHOLDER ─────────────────────────────────────────────────────


/**
 * Detects the platform from a message body, extracts the URL,
 * routes to the correct downloader, and returns a unified result.
 *
 * @param {string} messageBody  full WhatsApp message text
 * @returns {Promise<{
 *   buffer: Buffer,
 *   mimetype: string,
 *   filename: string,
 *   platform: string,
 *   meta: object,
 * } | null>}
 */
async function downloadReel(messageBody) {
    const platform = detectPlatform(messageBody);
    if (!platform) return null;
 
    const url = extractURL(messageBody);
    if (!url) return null;
 
    console.log(`[Router] Platform: ${platform.toUpperCase()} | URL: ${url}`);
 
    switch (platform) {
        case 'instagram': {
            const result = await downloadInstagramReel(url);
            return { ...result, platform };
        }
 
        // case 'facebook': {
        //     const result = await downloadFacebookReel(url);
        //     return { ...result, platform };
        // }
 
        // case 'youtube': {
        //     const result = await downloadYouTubeShort(url);
        //     return { ...result, platform };
        // }
 
        default:
            throw new Error(`No downloader implemented yet for: ${platform}`);
    }
}
 
module.exports = { isReelURL, detectPlatform, extractURL, downloadReel };
 