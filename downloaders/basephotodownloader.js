const https = require("https");
const http = require("http");
const path = require("path");
const { URL } = require("url");

const MAX_REDIRECTS = 5;
const DEFAULT_HEADERS = {
  "User-Agent":
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36",
  Accept: "image/avif,image/webp,image/apng,image/svg+xml,image/*,*/*;q=0.8",
  "Accept-Language": "en-US,en;q=0.9",
};

function extensionFromContentType(contentType = "") {
  if (contentType.includes("image/jpeg")) return "jpg";
  if (contentType.includes("image/png")) return "png";
  if (contentType.includes("image/webp")) return "webp";
  if (contentType.includes("image/gif")) return "gif";
  if (contentType.includes("image/svg+xml")) return "svg";
  if (contentType.includes("image/bmp")) return "bmp";
  if (contentType.includes("image/tiff")) return "tiff";
  if (contentType.includes("image/avif")) return "avif";
  return null;
}

function extensionFromPathname(pathname = "") {
  const ext = path.extname(pathname || "").toLowerCase().replace(".", "");
  if (!ext) return null;
  if (["jpg", "jpeg", "png", "webp", "gif", "svg", "bmp", "tiff", "avif"].includes(ext)) {
    return ext === "jpeg" ? "jpg" : ext;
  }
  return null;
}

function sanitizeFilename(name) {
  return String(name || "image")
    .replace(/[\\/:*?"<>|]/g, "_")
    .trim() || "image";
}

function fetchImageBuffer(url, redirects = 0) {
  return new Promise((resolve, reject) => {
    const parsed = new URL(url);
    const client = parsed.protocol === "https:" ? https : http;

    const req = client.get(
      url,
      { headers: DEFAULT_HEADERS },
      (res) => {
        if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
          if (redirects >= MAX_REDIRECTS) {
            reject(new Error("Too many redirects while downloading image."));
            return;
          }
          const nextUrl = new URL(res.headers.location, url).toString();
          resolve(fetchImageBuffer(nextUrl, redirects + 1));
          return;
        }

        if (res.statusCode !== 200) {
          reject(new Error(`Image download failed — HTTP ${res.statusCode}`));
          return;
        }

        const chunks = [];
        res.on("data", (chunk) => chunks.push(chunk));
        res.on("end", () => {
          const buffer = Buffer.concat(chunks);
          resolve({
            buffer,
            contentType: String(res.headers["content-type"] || "").toLowerCase(),
            finalUrl: url,
          });
        });
      },
    );

    req.on("error", reject);
    req.setTimeout(60000, () => req.destroy(new Error("Image request timeout.")));
  });
}

async function basePhotoDownloader(url) {
  const { buffer, contentType, finalUrl } = await fetchImageBuffer(url);

  if (!contentType.startsWith("image/")) {
    throw new Error(`Photo URL did not return an image (content-type: ${contentType || "unknown"}).`);
  }

  const parsed = new URL(finalUrl);
  const ext = extensionFromContentType(contentType) || extensionFromPathname(parsed.pathname) || "jpg";
  const baseName = path.parse(path.basename(parsed.pathname || "")).name || "image";
  const filename = `${sanitizeFilename(baseName)}.${ext}`;
  const mimetype = contentType.split(";")[0] || "image/jpeg";

  return {
    buffer,
    mimetype,
    filename,
    meta: {
      sourceUrl: url,
      finalUrl,
      fileSize: buffer.length,
      contentType: mimetype,
      isVideo: false,
    },
  };
}

module.exports = {
  basePhotoDownloader,
};
