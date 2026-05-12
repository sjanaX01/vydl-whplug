const { Client, LocalAuth, MessageMedia } = require("whatsapp-web.js");
const qrcode = require("qrcode-terminal");
const {
  isSocialMediaURL,
  downloadMedia,
  detectPlatform,
} = require("./downloader");

const TARGET_GROUP_NAME = "A wing Chodnas💩🫦👅";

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

client.on("message", async (msg) => {
  try {
    const chat = await msg.getChat();

    if (!chat.isGroup || chat.name !== TARGET_GROUP_NAME) return;

    const body = msg.body || "".trim();

    if (!body) return;
    if (!isSocialMediaURL(body)) return;

    console.log(
      `\n🎬 Social media URL detected from ${msg.author}:\n   ${body}`,
    );

    await handleOperation(msg, body);
  } catch (err) {
    console.error("❌ Error handling message:", err.message);
  }
});

async function handleOperation(msg, body) {
  try {
    const platform = detectPlatform(body);
    if (!platform) {
      console.log("Unsupported URL — skipping.");
      return;
    }

    const mediaData = await downloadMedia(body, platform);

    if (!mediaData) {
      await msg.reply("Url is not supported or could not be processed.");
      return;
    }

    const { buffer, mimetype, filename, meta } = mediaData;

    const caption = [
      meta?.duration ? `⏱ ${Math.round(meta.duration)}s` : undefined,
    ]
      .filter(Boolean)
      .join("\n");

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
        ? "⚙️ Instagram API changed. The `doc_id` in `downloaders/instagram.js` needs updating."
        : `⚙️ Download failed: ${err.message}`;

    await msg.reply("Download failed.");
  }
}

client.initialize();
