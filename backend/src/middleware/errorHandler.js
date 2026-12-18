import { AppError } from '../utils/AppError.js';

export function notFound(req, res, next) {
  next(new AppError(404, 'NOT_FOUND', `Route ${req.method} ${req.path} not found`));
}

// One error format for the whole API. Stack traces are never sent to the user.
export function errorHandler(err, req, res, next) {
  if (err.type === 'entity.parse.failed') {
    err = new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  } else if (err.type === 'entity.too.large') {
    err = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  }

  const known = err instanceof AppError;
  const status = known ? err.status : 500;

  if (!known) req.log?.error({ err }, 'Unhandled error');

  res.status(status).json({
    error: {
      code: known ? err.code : 'INTERNAL_ERROR',
      message: known ? err.message : 'Something went wrong. Please try again later.',
      ...(known && err.details ? { details: err.details } : {}),
    },
    requestId: req.id,
  });
}