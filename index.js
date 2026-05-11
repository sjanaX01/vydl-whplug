const { Client, LocalAuth, MessageMedia } = require('whatsapp-web.js');
const qrcode = require('qrcode-terminal');
const { isReelURL, downloadReel } = require('./downloader');

// ─── CONFIG ──────────────────────────────────────────────────────────────────
const TARGET_GROUP_NAME = 'A wing Chodnas💩🫦👅';
// ─────────────────────────────────────────────────────────────────────────────

const client = new Client({
    authStrategy: new LocalAuth({ clientId: 'reel-bot' }),
    puppeteer: {
        // Sending video requires Google Chrome (not Chromium)
        // Uncomment and set path if you have Chrome installed:
        // executablePath: '/usr/bin/google-chrome',
        args: ['--no-sandbox', '--disable-setuid-sandbox'],
    },
});

// ─── AUTH EVENTS ─────────────────────────────────────────────────────────────

client.on('qr', (qr) => {
    console.log('\n📱 Scan this QR code with WhatsApp:\n');
    qrcode.generate(qr, { small: true });
});

client.on('authenticated', () => {
    console.log('✅ Authenticated! Session saved locally.');
});

client.on('auth_failure', (msg) => {
    console.error('❌ Auth failed:', msg);
});

client.on('ready', () => {
    console.log(`\n🤖 Bot is live! Watching group: "${TARGET_GROUP_NAME}"`);
});

client.on('disconnected', (reason) => {
    console.warn('⚠️  Disconnected:', reason);
});

// ─── MESSAGE HANDLER ─────────────────────────────────────────────────────────

client.on('message', async (msg) => {
    try {
        const chat = await msg.getChat();

        // 1. Only respond in the target group
        if (!chat.isGroup || chat.name !== TARGET_GROUP_NAME) return;

        const body = msg.body?.trim();
        if (!body) return;

        // 2. Check if the message contains a reel/social media video URL
        if (!isReelURL(body)) return;

        console.log(`\n🎬 Reel URL detected from ${msg.author}:\n   ${body}`);

        // 3. Try to download and send the video
        await handleReelDownload(msg, body);

    } catch (err) {
        console.error('❌ Error handling message:', err.message);
    }
});

// ─── REEL HANDLER ────────────────────────────────────────────────────────────


async function handleReelDownload(msg, body) {
    try {
        const videoData = await downloadReel(body);
 
        if (!videoData) {
            await msg.reply('⚙️ *Currently in Development...*\nCould not find a supported reel in that message.');
            return;
        }
 
        const { buffer, mimetype, filename, platform, meta } = videoData;
 
        const platformEmoji = { instagram: '📸', facebook: '📘', youtube: '▶️', tiktok: '🎵' };
        const emoji   = platformEmoji[platform] ?? '🎬';
        const caption = [
            `${emoji} *${platform.charAt(0).toUpperCase() + platform.slice(1)} Reel*`,
            meta?.username ? `👤 @${meta.username}` : null,
            meta?.duration ? `⏱ ${Math.round(meta.duration)}s` : null,
        ].filter(Boolean).join('\n');
 
        const media = new MessageMedia(mimetype, buffer.toString('base64'), filename);
        await msg.reply(media, null, { caption });
 
        console.log(`✅ Sent ${platform} reel (${Math.floor(buffer.length / 1024)} KB)`);
 
    } catch (err) {
        console.error('❌ Download/send failed:', err.message);
 
        // Tell the group something went wrong, with context
        const errMsg = err.message.includes('private')
            ? '🔒 That reel is private — I can\'t download it.'
            : err.message.includes('doc_id') || err.message.includes('GraphQL')
            ? '⚙️ Instagram API changed. The `doc_id` in `downloaders/instagram.js` needs updating.'
            : `⚙️ Download failed: ${err.message}`;
 
        await msg.reply(errMsg);
    }
}

// ─── BOOT ─────────────────────────────────────────────────────────────────────

client.initialize();
