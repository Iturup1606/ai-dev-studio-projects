/**
 * Local .env loading for development.
 * Vercel / production inject env via process.env — files are optional there.
 * Never overrides variables already set in the environment.
 */
const fs = require('fs');
const path = require('path');

function unquote(value) {
  const v = value.trim();
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
    return v.slice(1, -1);
  }
  return v;
}

function applyEnvLines(content) {
  let count = 0;
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!key || process.env[key] !== undefined) continue;
    process.env[key] = unquote(line.slice(eq + 1));
    count += 1;
  }
  return count;
}

function loadEnvFile(filePath) {
  try {
    if (!fs.existsSync(filePath)) return 0;
    const content = fs.readFileSync(filePath, 'utf8');
    return applyEnvLines(content);
  } catch {
    return 0;
  }
}

function loadLocalEnv() {
  const backendDir = __dirname;
  const rootDir = path.join(backendDir, '..');
  const candidates = [
    path.join(rootDir, '.env'),
    path.join(rootDir, '.env.local'),
    path.join(backendDir, '.env'),
    path.join(backendDir, '.env.local'),
  ];

  const loaded = [];
  for (const filePath of candidates) {
    const n = loadEnvFile(filePath);
    if (n > 0) loaded.push({ file: filePath, vars: n });
  }
  return loaded;
}

module.exports = { loadLocalEnv, loadEnvFile };
