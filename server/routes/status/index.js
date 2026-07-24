/**
 * Status routes:
 * - GET /status.json : machine-readable status of connected door hardware
 * - GET /status      : human-readable HTML, including the git revision the
 *                      server is running (so you can tell from a phone
 *                      whether a deploy actually happened)
 */

function registerStatusRoute(app, { statusLog, gitInfo, service }) {
  function getStatus() {
    const status = {};
    for (const ip of Object.keys(statusLog)) {
      const entries = statusLog[ip];
      if (entries.length === 0) {
        status[ip] = "Online";
        continue;
      }
      const last = entries[entries.length - 1];
      const elapsed = new Date() - new Date(last.timestamp);
      if (elapsed > 4000) {
        const lastTimestamp = new Date(last.timestamp).toLocaleString("en-GB", {
          timeZone: process.env.TZ || "Europe/Brussels",
        });
        status[ip] = `Offline since ${lastTimestamp} (${Math.round(elapsed / 1000)}s ago)`;
      } else {
        status[ip] = `${last.userAgent}${last.deviceId ? ` [${last.deviceId}]` : ""} online`;
      }
    }
    return status;
  }

  app.get("/status.json", (req, res) => {
    res
      .status(200)
      .header("Content-Type", "application/json")
      .send(JSON.stringify(getStatus(), null, 2));
  });

  app.get("/status", (req, res) => {
    const status = getStatus();
    const rows = Object.entries(status)
      .map(
        ([ip, s]) =>
          `<tr><td>${ip}</td><td class="${s.startsWith("Offline") ? "offline" : "online"}">${s}</td></tr>`,
      )
      .join("\n");

    const html = `
  <html>
    <head>
      <link rel="stylesheet" href="/styles.css">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>Door status</title>
      <style>
        table { margin: 1em auto; border-collapse: collapse; }
        td { padding: 0.4em 1em; border-bottom: 1px solid #ddd; }
        .online { color: green; }
        .offline { color: red; }
        .git { color: #888; font-size: 0.85em; margin-top: 2em; }
      </style>
    </head>
    <body>
      <h1>Door status</h1>
      <p>Door is currently <strong>${service.door.isOpen() ? "open" : "closed"}</strong></p>
      <h2>Connected hardware</h2>
      ${rows ? `<table>${rows}</table>` : "<p>No device has polled /check yet</p>"}
      <p class="git">
        Server version: ${gitInfo.hash}${gitInfo.message ? ` — ${gitInfo.message}` : ""}
        ${gitInfo.date ? `(${gitInfo.date})` : ""}
      </p>
      <p><a href="/status.json">raw JSON</a> · <a href="/log">access log</a></p>
    </body>
  </html>`;
    res.status(200).header("content-type", "text/html").send(html);
  });
}

module.exports = { registerStatusRoute };
