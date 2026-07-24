/**
 * GET /favicon.ico — redirects to the deployment's SpaceAPI logo
 * (spaceInfo.logo) so the browser tab icon matches the community, not a
 * hardcoded default. Falls back to a neutral unbranded icon when
 * SPACE_INFO_URL is unset or hasn't resolved a logo yet.
 */

const path = require("path");

function registerFaviconRoute(app, { spaceInfo = {} }) {
  app.get("/favicon.ico", (req, res) => {
    if (spaceInfo.logo) {
      return res.redirect(302, spaceInfo.logo);
    }
    res.type("image/svg+xml");
    res.sendFile(path.join(__dirname, "../../public/favicon-default.svg"));
  });
}

module.exports = { registerFaviconRoute };
