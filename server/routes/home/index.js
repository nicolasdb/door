/**
 * GET / — homepage: today's visitors and recent access log entries.
 * Reads the persistent structured log, so it survives restarts.
 */

const DEFAULT_AVATAR =
  "https://www.gravatar.com/avatar/00000000000000000000000000000000?d=mp";

function registerHomeRoute(app, { service, spaceInfo = {} }) {
  function todayEntries() {
    const tz = process.env.TZ || "Europe/Brussels";
    const today = new Date().toLocaleDateString("en-GB", { timeZone: tz });
    return service.log
      .getAccessLog()
      .filter(
        (e) =>
          new Date(e.timestamp).toLocaleDateString("en-GB", { timeZone: tz }) ===
          today,
      );
  }

  function avatarFor(entry) {
    const member = entry.memberId
      ? service.access.getMember(entry.memberId)
      : null;
    return member?.avatar || DEFAULT_AVATAR;
  }

  app.get("/", (req, res) => {
    const entries = todayEntries();
    const seen = new Set();
    const visitors = entries.filter((e) => {
      if (seen.has(e.memberId || e.name)) return false;
      seen.add(e.memberId || e.name);
      return true;
    });

    const grid =
      visitors.length === 0
        ? "<p>No visitors today</p>"
        : `<div class="today-visitors"><h2>Today's Visitors</h2><div class="avatar-grid">${visitors
            .map(
              (e) => `
      <div class="today-user">
        <img class="today-avatar" src="${avatarFor(e)}" alt="Avatar">
        <div class="today-name">${e.name}</div>
      </div>`,
            )
            .join("")}</div></div>`;

    const recent = service.log
      .getAccessLog()
      .slice(-10)
      .reverse()
      .map(
        (e) => `
    <div class="log-entry">
      <img class="avatar" src="${avatarFor(e)}" alt="Avatar">
      <div class="log-content">
        <div class="username">${e.name}</div>
        <div class="timestamp">${new Date(e.timestamp).toLocaleString("en-GB", {
          timeZone: process.env.TZ || "Europe/Brussels",
        })}</div>
      </div>
    </div>`,
      )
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
      <title>${spaceInfo.space || "Door"}</title>
      <link rel="icon" href="/favicon.ico">
    </head>
    <body>
      ${logo}
      ${grid}
      <h2>Door Access Log</h2>
      ${recent || "<p>No door activity recorded yet</p>"}
    </body>
  </html>`;
    res.status(200).header("content-type", "text/html").send(html);
  });
}

module.exports = { registerHomeRoute };
