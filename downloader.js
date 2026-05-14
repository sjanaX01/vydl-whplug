const { baseDownloader } = require("./downloaders/basedownloader");
const { basePhotoDownloader } = require("./downloaders/basephotodownloader");
const { downloadInstagramMedia } = require("./downloaders/instagram");
const { PlatformDetector } = require("./platform");

const IMAGE_EXT = /\.(jpg|jpeg|png|webp|gif|bmp|tiff|svg)(?:$|[?#])/i;

function detectPlatform(url) {
  const detector = new PlatformDetector();
  return detector.detect(url);
}

function detectUrl(text) {
  const urlRegex = /https?:\/\/[^\s<>'"]+/gi;
  const match = text.match(urlRegex);
  return match ? match[0] : null;
}

function isSocialMediaURL(text) {
  const url = detectUrl(text);
  if (!url) {
    console.log("url is not detected");
    return null;
  }
  return detectPlatform(url);
}

async function downloadMedia(messageBody, platform) {
  const url = detectUrl(messageBody);
  if (!url) return null;

  if (platform === "Instagram") {
    const result = await downloadInstagramMedia(url);
    return { ...result, platform };
  }

  const downloader = IMAGE_EXT.test(url) ? basePhotoDownloader : baseDownloader;
  const result = await downloader(url);
  return { ...result, platform };
}

module.exports = { isSocialMediaURL, detectPlatform, detectUrl, downloadMedia };


