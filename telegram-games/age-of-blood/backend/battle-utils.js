function battleSimOpts(session) {
  return session?.seed ? { seed: session.seed } : {};
}

module.exports = { battleSimOpts };
