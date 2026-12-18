import { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { config } from '../../config/env.js';
import { AppError } from '../../utils/AppError.js';
import { validateBody } from '../../utils/validate.js';
import { authenticate } from '../../middleware/auth.js';
import { writeAudit } from '../audit/audit.service.js';
import { signAccessToken, issueRefreshToken, rotateRefreshToken, revokeFamily } from './token.service.js';

const COOKIE_NAME = 'medicore_rt';
const cookieOptions = () => ({
  httpOnly: true,                          // JavaScript in the browser cannot read it
  secure: config.env === 'production',     // HTTPS only in production
  sameSite: 'strict',
  path: '/api/v1/auth',
  maxAge: config.jwt.refreshDays * 24 * 60 * 60 * 1000,
});

// Same work for unknown emails, so attackers cannot detect which emails exist
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(254),
  password: z.string().min(1).max(200),
});

export function createAuthRouter() {
  const router = Router();

  const loginLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,          // only failed attempts count
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler: (req, res, next) =>
      next(new AppError(429, 'TOO_MANY_ATTEMPTS', 'Too many login attempts. Try again in 15 minutes.')),
  });

  router.post('/login', loginLimiter, validateBody(loginSchema), async (req, res) => {
    const db = req.app.locals.db;
    const { email, password } = req.body;

    const { rows } = await db.query(
      'SELECT id, email, password_hash, role, is_active FROM users WHERE email = $1', [email]);
    const user = rows[0];
    const passwordOk = await bcrypt.compare(password, user?.password_hash ?? DUMMY_HASH);

    if (!user || !passwordOk || !user.is_active) {
      await writeAudit(db, req, { action: 'LOGIN_FAILED', entityType: 'auth', details: { email } });
      throw new AppError(401, 'INVALID_CREDENTIALS', 'Email or password is incorrect');
    }

    const accessToken = signAccessToken(user);
    const refreshToken = await issueRefreshToken(db, user.id);
    await writeAudit(db, req, { action: 'LOGIN_SUCCESS', entityType: 'auth', actor: user });

    res.cookie(COOKIE_NAME, refreshToken, cookieOptions());
    res.json({
      data: {
        accessToken, tokenType: 'Bearer', expiresIn: config.jwt.accessExpiresIn,
        user: { id: user.id, email: user.email, role: user.role },
      },
    });
  });

  router.post('/refresh', async (req, res) => {
    const db = req.app.locals.db;
    const token = req.cookies?.[COOKIE_NAME];
    if (!token) throw new AppError(401, 'NO_SESSION', 'Please login again');

    const result = await rotateRefreshToken(db, token);

    if (result.status === 'reused') {
      await writeAudit(db, req, { action: 'REFRESH_TOKEN_REUSE', entityType: 'auth', actor: result.user });
      res.clearCookie(COOKIE_NAME, { path: '/api/v1/auth' });
      throw new AppError(401, 'SESSION_REVOKED', 'Session was closed for safety. Please login again.');
    }
    if (result.status !== 'ok') {
      res.clearCookie(COOKIE_NAME, { path: '/api/v1/auth' });
      throw new AppError(401, 'NO_SESSION', 'Please login again');
    }

    res.cookie(COOKIE_NAME, result.refreshToken, cookieOptions());
    res.json({ data: { accessToken: signAccessToken(result.user), tokenType: 'Bearer', expiresIn: config.jwt.accessExpiresIn } });
  });

  router.post('/logout', async (req, res) => {
    const token = req.cookies?.[COOKIE_NAME];
    if (token) await revokeFamily(req.app.locals.db, token);
    res.clearCookie(COOKIE_NAME, { path: '/api/v1/auth' });
    res.status(204).end();
  });

  router.get('/me', authenticate, async (req, res) => {
    const { rows } = await req.app.locals.db.query(
      `SELECT u.id, u.email, u.role,
              COALESCE(s.first_name, p.first_name) AS first_name,
              COALESCE(s.last_name,  p.last_name)  AS last_name,
              s.id AS staff_id, p.id AS patient_id
         FROM users u
         LEFT JOIN staff s    ON s.user_id = u.id
         LEFT JOIN patients p ON p.user_id = u.id
        WHERE u.id = $1 AND u.is_active`,
      [req.user.id],
    );
    if (!rows[0]) throw new AppError(401, 'INVALID_TOKEN', 'Please login again');
    res.json({ data: rows[0] });
  });

  return router;
}