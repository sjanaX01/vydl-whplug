class PlatformDetector {
  normalizeHost(host) {
    // host.lower().split(":", 1)[0]
    let h = host.toLowerCase().split(":")[0];

    const prefixes = ["www.", "m.", "mobile.", "web."];
    for (const prefix of prefixes) {
      if (h.startsWith(prefix)) {
        return h.slice(prefix.length);
      }
    }
    return h;
  }
  detect(url) {
    try {
      const parsed = new URL(url);
      if (!["http:", "https:"].includes(parsed.protocol) || !parsed.hostname) {
        return "Invalid URL";
      }
      const host = this.normalizeHost(parsed.hostname);
      const platform = host.split(".")[0];
      return platform.charAt(0).toUpperCase() + platform.slice(1);
    } catch (e) {
      return "Invalid URL";
    }
  }
}

module.exports = {PlatformDetector}