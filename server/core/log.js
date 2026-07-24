/**
 * Append-only structured logs, surviving restarts.
 *
 * Two JSON-line files: door_access.log (granted) and door_errors.log
 * (denied attempts, with the reason). LOG_DIR env selects the directory
 * (point it at a mounted volume in production); falls back to the app
 * directory when unset or not writable.
 */

const fs = require("fs");
const path = require("path");

function resolveLogDir(fallbackDir) {
  const dir = process.env.LOG_DIR || fallbackDir;
  try {
    fs.mkdirSync(dir, { recursive: true });
    fs.accessSync(dir, fs.constants.W_OK);
    return dir;
  } catch (error) {
    console.warn(
      `>>> [log] LOG_DIR ${dir} not usable (${error.message}); falling back to ${fallbackDir}`,
    );
    return fallbackDir;
  }
}

function createLogger({ dir }) {
  const logDir = resolveLogDir(dir);
  const accessLogFile = path.join(logDir, "door_access.log");
  const errorLogFile = path.join(logDir, "door_errors.log");
  console.log(">>> [log] Logging to", logDir);

  function appendLine(file, entry) {
    try {
      fs.appendFileSync(file, JSON.stringify(entry) + "\n", "utf8");
    } catch (error) {
      console.error(">>> [log] Failed to write", file, error.message);
    }
  }

  /** Read the last `limit` entries of a JSON-lines file (newest last). */
  function readEntries(file, limit = 200) {
    try {
      return fs
        .readFileSync(file, "utf8")
        .split("\n")
        .filter(Boolean)
        .slice(-limit)
        .map((line) => {
          try {
            return JSON.parse(line);
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch (error) {
      if (error.code !== "ENOENT") {
        console.error(">>> [log] Failed to read", file, error.message);
      }
      return [];
    }
  }

  return {
    logDir,
    access(name, method, metadata = {}) {
      appendLine(accessLogFile, {
        timestamp: new Date().toISOString(),
        status: "granted",
        name,
        method,
        ...metadata,
      });
    },
    denied(name, reason, metadata = {}) {
      console.log(">>> [log] Access denied:", name, "-", reason);
      appendLine(errorLogFile, {
        timestamp: new Date().toISOString(),
        status: "denied",
        name,
        reason,
        ...metadata,
      });
    },
    getAccessLog: (limit) => readEntries(accessLogFile, limit),
    getErrorLog: (limit) => readEntries(errorLogFile, limit),
  };
}

module.exports = { createLogger };
