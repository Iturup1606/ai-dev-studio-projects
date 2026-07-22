// Catch-all для /api/* — все вложенные пути проксируются в Express.
// vercel.json rewrite: /api/(.*) → /api/[...path]
module.exports = require('./_bridge.js')();
