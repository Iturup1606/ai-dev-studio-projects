function battleSimOpts(session, extra = {}) {
  const opts = session?.seed ? { seed: session.seed } : {};
  return { ...opts, ...extra };
}

module.exports = { battleSimOpts };
