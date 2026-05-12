const fetch = require("node-fetch");

const BASE = "http://localhost:8000";

function guessMimeType(ext) {
  const normalized = String(ext || "")
    .toLowerCase()
    .replace(/^\./, "");
  if (normalized === "mp4") return "video/mp4";
  if (normalized === "webm") return "video/webm";
  if (normalized === "mov") return "video/quicktime";
  if (normalized === "mkv") return "video/x-matroska";
  return "video/mp4";
}

// ── Long-poll with auto-retry ─────────────────────────────────────────────────
async function waitUntilDone(job_id, { timeout = 300, maxRetries = 10 } = {}) {
  let attempt = 0;

  while (true) {
    console.log(`Polling... (attempt ${++attempt})`);

    const res = await fetch(
      `${BASE}/api/video/${job_id}/wait?timeout=${timeout}`,
    );

    // Job done or failed
    if (res.ok) {
      const data = await res.json();

      if (data.status === "done") return data;
      if (data.status === "failed")
        throw new Error(`Job failed: ${data.error}`);

      // Still queued/processing — poll again
      console.log(
        `Status: ${data.status}, position: ${data.position} — retrying...`,
      );
      await new Promise(r => setTimeout(r, 2000)); // 2s breathing room
      continue;
    }

    // 408 = server-side timeout (job not done within the wait window) — retry
    if (res.status === 408) {
      if (attempt >= maxRetries)
        throw new Error(`Timed out after ${maxRetries} attempts.`);
      console.log("Server timeout — re-polling...");
      continue;
    }

    // 404 = job not found
    if (res.status === 404) {
      throw new Error(`Job '${job_id}' not found.`);
    }

    // Guard against infinite loops
    if (attempt >= maxRetries) {
      throw new Error(`Job still not done after ${maxRetries} attempts.`);
    }

    // Any other unexpected error
    const err = await res.text();
    throw new Error(`Unexpected error — HTTP ${res.status}: ${err}`);
  }
}

// ── Main flow ─────────────────────────────────────────────────────────────────
async function downloadVideo(url) {
  // Step 1: Submit
  console.log("Submitting job...");
  const submitRes = await fetch(`${BASE}/api/video?background=true`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url }),
  });

  if (!submitRes.ok) {
    throw new Error(`Submit failed — HTTP ${submitRes.status}`);
  }

  const { job_id } = await submitRes.json();
  console.log(`Job queued — ID: ${job_id}`);

  // Step 2: Long-poll with auto-retry until truly done
  const waitData = await waitUntilDone(job_id, {
    timeout: 300, // each /wait call waits up to 300s server-side
    maxRetries: 10, // retry up to 10 times before giving up
  });

  console.log("Job done!", waitData.meta?.title);

  // Step 3: Download file
  console.log("Downloading file...");
  const fileRes = await fetch(`${BASE}/api/video/${job_id}/file`);

  if (!fileRes.ok) {
    throw new Error(`Download failed — HTTP ${fileRes.status}`);
  }

  const metaHeader = fileRes.headers.get("x-video-metadata");
  const meta = metaHeader ? JSON.parse(metaHeader) : (waitData.meta ?? {});
  const contentTypeHeader = fileRes.headers.get("content-type");

  const filename = `${meta.title ?? "video"}.${meta.ext ?? "mp4"}`.replace(
    /[\\/:*?"<>|]/g,
    "_",
  );
  const mimetype = contentTypeHeader || guessMimeType(meta.ext);

  const buffer = Buffer.from(await fileRes.arrayBuffer());
  //   await writeFile(filename, buffer);

  //   console.log(`Saved: ${filename}`);
  return { buffer, filename, mimetype, meta };
}

module.exports = {
  downloadVideo,
};
