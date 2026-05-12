const { downloadVideo } = require("../mediafetch");

async function baseDownloader(url) {
  const { buffer, filename, mimetype, meta } = await downloadVideo(url);

  return { buffer, filename, mimetype, meta };
}

module.exports = {
  baseDownloader,
};
