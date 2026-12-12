// Minimal CORS for the read-only API. `origin` may be "*" or a comma-separated list.

function createCors(origin) {
  const allowAll = origin === '*';
  const allowed = new Set(origin.split(',').map((o) => o.trim()).filter(Boolean));

  return function cors(req, res, next) {
    const requestOrigin = req.headers.origin;

    if (allowAll) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (requestOrigin && allowed.has(requestOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', requestOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Expose-Headers', 'X-Cache');

    if (req.method === 'OPTIONS') return res.sendStatus(204);
    return next();
  };
}

module.exports = { createCors };
