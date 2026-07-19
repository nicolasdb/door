/**
 * Space profile from a SpaceAPI endpoint (https://spaceapi.io/, v15).
 *
 * SPACE_INFO_URL points at the deployment community's SpaceAPI JSON (e.g.
 * https://openfab.be/openfab.json); the HTML pages use its space name,
 * logo and url for branding, so nothing community-specific is hardcoded
 * in this repo. Unset -> defaults below, no fetch (same self-disable
 * convention as the chat adapters).
 *
 * Fetched at startup and refreshed periodically; a failed fetch keeps the
 * previous (or default) values and never blocks boot.
 */

const REFRESH_INTERVAL_MS = 1000 * 60 * 60 * 6; // 6 hours

const DEFAULTS = {
  space: "Door",
  logo: null,
  url: null,
};

function createSpaceInfo({ url = process.env.SPACE_INFO_URL } = {}) {
  const info = { ...DEFAULTS };

  async function refresh() {
    if (!url) return;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(10_000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (typeof data.space === "string" && data.space) info.space = data.space;
      if (typeof data.logo === "string" && data.logo) info.logo = data.logo;
      if (typeof data.url === "string" && data.url) info.url = data.url;
      console.log(`>>> [spaceinfo] loaded profile for "${info.space}"`);
    } catch (error) {
      console.warn(`>>> [spaceinfo] fetch failed (${error.message}); keeping current values`);
    }
  }

  if (url) {
    refresh();
    const timer = setInterval(refresh, REFRESH_INTERVAL_MS);
    timer.unref(); // don't keep the process alive just for refreshes
  } else {
    console.log(">>> [spaceinfo] SPACE_INFO_URL not set, using defaults");
  }

  return info; // routes hold this reference; refresh mutates it in place
}

module.exports = { createSpaceInfo };
