import jwt from 'jsonwebtoken';
import { config } from '../config/env.js';
import { AppError } from '../utils/AppError.js';
import { writeAudit } from '../modules/audit/audit.service.js';

// Checks "Authorization: Bearer <token>" and sets req.user = { id, role }
export function authenticate(req, res, next) {
  const [scheme, token] = (req.get('authorization') ?? '').split(' ');
  if (scheme !== 'Bearer' || !token) {
    return next(new AppError(401, 'UNAUTHENTICATED', 'Login required'));
  }
  try {
    const payload = jwt.verify(token, config.jwt.accessSecret, { algorithms: ['HS256'], issuer: 'medicore-api' });
    req.user = { id: payload.sub, role: payload.role };
    next();
  } catch {
    next(new AppError(401, 'INVALID_TOKEN', 'Session expired or invalid. Please login again.'));
  }
}

// Role check (RBAC). Denied attempts are written to the audit log.
export function requireRole(...roles) {
  return async (req, res, next) => {
    if (roles.includes(req.user?.role)) return next();
    try {
      await writeAudit(req.app.locals.db, req, {
        action: 'ACCESS_DENIED', entityType: 'route',
        entityId: `${req.method} ${req.originalUrl}`, details: { requiredRoles: roles },
      });
    } catch (err) {
      req.log?.error({ err }, 'Audit write failed');
    }
    next(new AppError(403, 'FORBIDDEN', 'You do not have permission for this action'));
  };
}