const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const {
  isSocialMediaURL,
  downloadMedia,
  detectUrl,
} = require("./downloader");

const TARGET_GROUP_NAME = "A wing Chodnas💩🫦👅";
const DEFAULT_MAX_MEDIA_MB = 100;
// const parsedLimitMb = Number(process.env.WHATSAPP_MAX_MEDIA_SIZE_MB);
// const WHATSAPP_MAX_MEDIA_SIZE_MB =
//   Number.isFinite(parsedLimitMb) && parsedLimitMb > 0
//     ? parsedLimitMb
//     : DEFAULT_MAX_MEDIA_MB;
const WHATSAPP_MAX_MEDIA_SIZE_MB = 1900
const WHATSAPP_MAX_MEDIA_SIZE_BYTES = Math.floor(
  WHATSAPP_MAX_MEDIA_SIZE_MB * 1024 * 1024,
);

let processingQueue = Promise.resolve();

const client = new Client({
  authStrategy: new LocalAuth({ clientId: "reel-bot" }),
  puppeteer: {
    // Sending video requires Google Chrome (not Chromium)
    // Uncomment and set path if you have Chrome installed:
    // executablePath: '/usr/bin/google-chrome',
    args: ["--no-sandbox", "--disable-setuid-sandbox"],
  },
});

client.on("qr", (qr) => {
  console.log("\n📱 Scan this QR code with WhatsApp:\n");
  qrcode.generate(qr, { small: true });
});

client.on("authenticated", () => {
  console.log("✅ Authenticated! Session saved locally.");
});

client.on("auth_failure", (msg) => {
  console.error("❌ Auth failed:", msg);
});

client.on("ready", () => {
  console.log(`\n🤖 Bot is live! Watching group: "${TARGET_GROUP_NAME}"`);
});

client.on("disconnected", (reason) => {
  console.warn("⚠️  Disconnected:", reason);
});

client.on("message_create", async (msg) => {
  try {
    const chat = await msg.getChat();

    if (!chat.isGroup || chat.name !== TARGET_GROUP_NAME) return;

    const body = (msg.body || "").trim();
    const url = detectUrl(body);
    const platform = isSocialMediaURL(body);

    if (!body) return;
    if (!url || !platform || platform === "Invalid URL") return;

    console.log(
      `\n🎬 Social media URL detected from ${msg.author}:\n   ${body}`,
    );

    try {
      await msg.reply("⏳ Processing...");
    } catch (replyErr) {
      console.error("⚠️ Could not send processing message:", replyErr.message);
    }

    processingQueue = processingQueue
      .then(() => handleOperation(msg, url, platform))
      .catch((err) => {
        console.error("❌ Queue item failed:", err.message);
      });
  } catch (err) {
    console.error("❌ Error handling message:", err.message);
  }
});


async function handleOperation(msg, url, platform) {
  try {
    console.log(`Detected platform: ${platform}`);

    const mediaData = await downloadMedia(url, platform);

    if (!mediaData) {
      await msg.reply("Url is not supported or could not be processed.");
      return;
    }

    const { buffer, mimetype, filename } = mediaData;

    if (buffer.length > WHATSAPP_MAX_MEDIA_SIZE_BYTES) {
      const sizeMb = (buffer.length / (1024 * 1024)).toFixed(2);
      await msg.reply(
        `⚠️ Can't send this media on WhatsApp because it is ${sizeMb} MB, above the ${WHATSAPP_MAX_MEDIA_SIZE_MB} MB limit.`,
      );
      return;
    }

    const caption = [platform].filter(Boolean).join("\n");

    const media = new MessageMedia(
      mimetype,
      buffer.toString("base64"),
      filename,
    );
    await msg.reply(media, undefined, { caption });

    console.log(
      `✅ Sent ${platform} reel (${Math.floor(buffer.length / 1024)} KB)`,
    );
  } catch (err) {
    console.error("❌ Download/send failed:", err.message);

    const errMsg = err.message.includes("private")
      ? "🔒 That reel is private — I can't download it."
      : err.message.includes("doc_id") || err.message.includes("GraphQL")
        ? "Instagram API changed. The `doc_id` in `downloaders/instagram.js` needs updating."
        : `❌ Download failed`;

    await msg.reply(errMsg);
  }
}

client.initialize();
