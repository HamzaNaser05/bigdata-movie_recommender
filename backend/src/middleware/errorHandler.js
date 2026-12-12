// Error types and the final Express error handler.
// Every error leaves the API as { error: { code, message } }.

class HttpError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const badRequest = (message) => new HttpError(400, 'BAD_REQUEST', message);
const notFound = (message) => new HttpError(404, 'NOT_FOUND', message);

// MongoDB driver errors that mean "the database is unreachable".
const MONGO_UNAVAILABLE = new Set([
  'MongoServerSelectionError',
  'MongoNetworkError',
  'MongoNetworkTimeoutError',
  'MongoTopologyClosedError',
  'MongoNotConnectedError',
]);

function notFoundHandler(req, _res, next) {
  next(notFound(`Route ${req.method} ${req.path} not found`));
}

function createErrorHandler({ logger = console } = {}) {
  // Express recognises error handlers by their four arguments.
  // eslint-disable-next-line no-unused-vars
  return function errorHandler(err, _req, res, _next) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { code: err.code, message: err.message } });
    }
    if (MONGO_UNAVAILABLE.has(err.name)) {
      logger.error(`[api] MongoDB unavailable: ${err.message}`);
      return res.status(503).json({ error: { code: 'UNAVAILABLE', message: 'Database unavailable' } });
    }
    if (err.type === 'entity.parse.failed') {
      return res.status(400).json({ error: { code: 'BAD_REQUEST', message: 'Invalid JSON body' } });
    }
    logger.error('[api] unexpected error', err);
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Internal server error' } });
  };
}

module.exports = { HttpError, badRequest, notFound, notFoundHandler, createErrorHandler };
