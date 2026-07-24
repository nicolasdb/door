/**
 * Express application setup: registers all routes with their dependencies.
 */

const express = require("express");
const path = require("path");

const { registerHomeRoute } = require("./routes/home");
const { registerCheckRoute } = require("./routes/check");
const { registerStatusRoute } = require("./routes/status");
const { registerLogRoute } = require("./routes/log");
const { registerFaviconRoute } = require("./routes/favicon");

function createApp(dependencies) {
  const app = express();

  registerHomeRoute(app, dependencies);
  registerCheckRoute(app, dependencies);
  registerStatusRoute(app, dependencies);
  registerLogRoute(app, dependencies);
  registerFaviconRoute(app, dependencies);

  app.use(express.static(path.join(__dirname, "public")));

  return app;
}

module.exports = { createApp };
