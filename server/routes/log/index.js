/**
 * Log routes:
 * - GET /log.json : raw structured log entries (granted + denied)
 * - GET /log      : human-readable HTML of recent accesses and denied
 *                   attempts with their reasons
 *
 * Entries include real member display names, so both routes require
 * LOG_ACCESS_TOKEN (query param `?token=` or `Authorization: Bearer`) once
 * set. If it's not set, the routes stay open and a warning is logged at
 * startup - fine for local dev, not for anything reachable behind nginx.
 */

function registerLogRoute(app, { service, spaceInfo = {} }) {
  const token = process.env.LOG_ACCESS_TOKEN;
  if (!token) {
    console.warn(
      ">>> [log] LOG_ACCESS_TOKEN not set; /log and /log.json are UNAUTHENTICATED",
    );
  }

  function requireToken(req, res, next) {
    if (!token) return next();
    const bearer = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
    if (req.query.token === token || bearer === token) return next();
    res.status(401).header("content-type", "text/plain").send("Unauthorized");
  }

  function getEntries() {
    const granted = service.log.getAccessLog();
    const denied = service.log.getErrorLog();
    return [...granted, ...denied].sort((a, b) =>
      a.timestamp < b.timestamp ? -1 : 1,
    );
  }

  app.get("/log.json", requireToken, (req, res) => {
    res
      .status(200)
      .header("Content-Type", "application/json")
      .send(JSON.stringify(getEntries(), null, 2));
  });

  app.get("/log", requireToken, (req, res) => {
    const entries = getEntries().slice(-100).reverse();
    const rows = entries
      .map((e) => {
        const time = new Date(e.timestamp).toLocaleString("en-GB", {
          timeZone: process.env.TZ || "Europe/Brussels",
        });
        const detail =
          e.status === "granted"
            ? `via ${e.method}${e.tier ? ` (${e.tier})` : ""}`
            : `denied — ${e.reason}`;
        return `<tr class="${e.status}">
          <td>${time}</td><td>${e.name}</td><td>${detail}</td>
        </tr>`;
      })
      .join("\n");

    const logoImg = spaceInfo.logo
      ? `<img src="${spaceInfo.logo}" class="logo" alt="${spaceInfo.space}" />`
      : "";
    const logo = spaceInfo.url
      ? `<a href="${spaceInfo.url}">${logoImg}</a>`
      : logoImg;

    const html = `
  <html>
    <head>
      <link rel="stylesheet" href="/styles.css">
      <meta name="viewport" content="width=device-width, initial-scale=1">
      <title>${spaceInfo.space || "Door"} log</title>
      <link rel="icon" href="/favicon.ico">
      <style>
        table { margin: 1em auto; border-collapse: collapse; text-align: left; }
        td { padding: 0.4em 0.8em; border-bottom: 1px solid #ddd; }
        tr.denied td { color: #a33; }
      </style>
    </head>
    <body>
      ${logo}
      <h1>${spaceInfo.space ? `${spaceInfo.space} — door access log` : "Door access log"}</h1>
      ${rows ? `<table>${rows}</table>` : "<p>No entries yet</p>"}
      <p><a href="/log.json">raw JSON</a> · <a href="/status">status</a></p>
    </body>
  </html>`;
    res.status(200).header("content-type", "text/html").send(html);
  });
}

module.exports = { registerLogRoute };
