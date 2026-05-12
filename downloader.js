const { baseDownloader } = require("./downloaders/basedownloader");
const { basePhotoDownloader } = require("./downloaders/basephotodownloader");
const { downloadInstagramMedia } = require("./downloaders/instagram");

const PLATFORM_PATTERNS = {
  instagram: [
    /instagram\.com\/(reels?|p|tv)\/[\w-]+/i,
    /instagr\.am\/p\/[\w-]+/i,
  ],
  facebook: [
    /facebook\.com\/(reel|watch|videos?)\/[\w-]+/i,
    /facebook\.com\/share\/[vr]\/[\w-]+/i,
    /facebook\.com\/watch\/?\\?v=\d+/i,
    /fb\.watch\/[\w-]+/i,
  ],
  youtube: [
    /youtube\.com\/shorts\/[\w-]+/i,
    /youtube\.com\/watch\?v=[\w-]+/i,
    /m\.youtube\.com\/watch\?v=[\w-]+/i,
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

const IMAGE_EXT = /\.(jpg|jpeg|png|webp|gif|bmp|tiff|svg)(?:$|[?#])/i;


function detectPlatform(text) {
  for (const [platform, patterns] of Object.entries(PLATFORM_PATTERNS)) {
        if (patterns.some((p) => p.test(text))) return platform;
  }
  return null;
}

function isSocialMediaURL(text) {
  return detectPlatform(text) !== null;
}

function extractURL(text) {
    const match = text.match(/(https?:\/\/[^\s]+)/);
    return match ? match[1] : null;
}
async function downloadMedia(messageBody, platform) {
  const url = extractURL(messageBody);
  if (!url) return null;

  if (platform === "instagram") {
    const result = await downloadInstagramMedia(url);
    return { ...result, platform };
  }

  const downloader = IMAGE_EXT.test(url) ? basePhotoDownloader : baseDownloader;
  const result = await downloader(url);
  return { ...result, platform };
}

module.exports = { isSocialMediaURL, detectPlatform, extractURL, downloadMedia };



