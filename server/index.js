require("dotenv").config();

// Default timezone for opening-hours checks and log display.
if (!process.env.TZ) {
  process.env.TZ = "Europe/Brussels";
}

const path = require("path");
const { execSync } = require("child_process");

const { createDoorService } = require("./core");
const { createSpaceInfo } = require("./core/spaceinfo");
const { createApp } = require("./app");
const { startDiscordAdapter } = require("./adapters/discord");
const { startMatrixAdapter } = require("./adapters/matrix");

// Access tiers are per-deployment config (real role ids stay out of git):
// copy access_tiers.example.json to access_tiers.json and fill it in. The
// example is a fallback so a fresh clone still boots.
let tiers;
try {
  tiers = require("./access_tiers.json");
} catch {
  console.warn(
    ">>> access_tiers.json not found; using access_tiers.example.json (no real role ids - copy and edit it)",
  );
  tiers = require("./access_tiers.example.json");
}

// Registered door-controller devices: device_id -> shared secret.
// See devices.example.json and DoorLock-M5stampC3U for the pairing scheme.
const devices = JSON.parse(process.env.DEVICE_SECRETS_JSON || "{}");

/**
 * Git revision shown on /status; computed once, fails gracefully.
 *
 * A container image doesn't carry a .git directory, so `git log` has
 * nothing to read there. The Docker build stamps GIT_COMMIT/GIT_COMMIT_MESSAGE/
 * GIT_COMMIT_DATE as build args (see Dockerfile) instead; those take
 * precedence when present. Local `npm start` still falls back to reading
 * git directly.
 */
function getGitInfo() {
  if (process.env.GIT_COMMIT) {
    return {
      hash: process.env.GIT_COMMIT,
      message: process.env.GIT_COMMIT_MESSAGE || "",
      date: process.env.GIT_COMMIT_DATE || "",
    };
  }
  const run = (cmd) => execSync(cmd, { cwd: __dirname }).toString().trim();
  try {
    return {
      hash: run("git rev-parse --short HEAD"),
      message: run("git log -1 --pretty=%s"),
      date: run("git log -1 --pretty=%cI"),
    };
  } catch (error) {
    console.warn(">>> Could not read git info:", error.message);
    return { hash: "unknown", message: "", date: "" };
  }
}

const gitInfo = getGitInfo();
console.log(">>> door started", new Date().toISOString());
console.log(">>> Git version:", gitInfo.hash, "-", gitInfo.message);
console.log(">>> Timezone:", process.env.TZ);

// Core service: door state machine + access engine + structured log.
const service = createDoorService({
  tiers,
  logDir: __dirname,
  openDurationMs: parseInt(process.env.DOOR_OPEN_DURATION_MS || "3000", 10),
});

// Chat adapters. Each starts only if its env vars are configured, so the
// server runs fine with any subset (or none, for local HTTP-only testing).
const adapters = [
  startDiscordAdapter({ service }),
  startMatrixAdapter({ service }),
].filter(Boolean);

// Per-device polling status shown on /status. Cleared in place daily at
// midnight (routes hold a reference to this object, so never reassign it).
const statusLog = {};
setInterval(
  () => {
    if (new Date().getHours() === 0) {
      for (const key of Object.keys(statusLog)) delete statusLog[key];
      console.log(">>> Resetting status log");
    }
  },
  1000 * 60 * 60,
);

// Community branding for the HTML pages, from a SpaceAPI endpoint.
const spaceInfo = createSpaceInfo();

const app = createApp({
  service,
  devices,
  spaceInfo,
  adapters,
  gitInfo,
  statusLog,
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Server is running on port ${PORT}`);
});

module.exports = app;
