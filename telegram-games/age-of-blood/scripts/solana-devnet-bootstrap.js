/** Resolve @solana/* and bs58 from backend/node_modules when run from repo root. */
const path = require('path');
const { createRequire } = require('module');

const backendRequire = createRequire(path.join(__dirname, '../backend/package.json'));

module.exports = backendRequire;
