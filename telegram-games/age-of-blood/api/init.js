const app = require("../backend/server.js");

module.exports = (req, res) => {
  req.url = "/init";
  return app(req, res);
};