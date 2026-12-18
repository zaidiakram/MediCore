import jwt from 'jsonwebtoken';
import { randomBytes, createHash, randomUUID } from 'node:crypto';
import { config } from '../../config/env.js';

export function signAccessToken(user) {
  return jwt.sign({ role: user.role }, config.jwt.accessSecret, {
    subject: user.id, expiresIn: config.jwt.accessExpiresIn, issuer: 'medicore-api', algorithm: 'HS256',
  });
}

export const hashToken = (token) => createHash('sha256').update(token).digest('hex');

// Refresh token = long random string. Only its hash is stored.
export async function issueRefreshToken(db, userId, familyId = randomUUID()) {
  const token = randomBytes(48).toString('base64url');
  await db.query(
    `INSERT INTO refresh_tokens (user_id, token_hash, family_id, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(days => $4::int))`,
    [userId, hashToken(token), familyId, config.jwt.refreshDays],
  );
  return token;
}

// Use a refresh token once and get a new one (rotation).
// Using an already-rotated token again = theft signal -> revoke the whole login family.
export async function rotateRefreshToken(db, token) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const { rows } = await client.query(
      `SELECT rt.id, rt.user_id, rt.family_id, rt.expires_at, rt.revoked_at, rt.revoke_reason, u.role, u.is_active
         FROM refresh_tokens rt JOIN users u ON u.id = rt.user_id
        WHERE rt.token_hash = $1
        FOR UPDATE OF rt`,
      [hashToken(token)],
    );
    const row = rows[0];

    if (!row) { await client.query('ROLLBACK'); return { status: 'invalid' }; }

    if (row.revoked_at) {
      if (row.revoke_reason === 'rotated') {
        await client.query(
          `UPDATE refresh_tokens SET revoked_at = now(), revoke_reason = 'reuse_detected'
            WHERE family_id = $1 AND revoked_at IS NULL`,
          [row.family_id],
        );
        await client.query('COMMIT');
        return { status: 'reused', user: { id: row.user_id, role: row.role } };
      }
      await client.query('ROLLBACK');
      return { status: 'invalid' };
    }

    if (row.expires_at < new Date() || !row.is_active) {
      await client.query('ROLLBACK');
      return { status: 'invalid' };
    }

    await client.query(`UPDATE refresh_tokens SET revoked_at = now(), revoke_reason = 'rotated' WHERE id = $1`, [row.id]);
    const newToken = await issueRefreshToken(client, row.user_id, row.family_id);
    await client.query('COMMIT');
    return { status: 'ok', user: { id: row.user_id, role: row.role }, refreshToken: newToken };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function revokeFamily(db, token) {
  await db.query(
    `UPDATE refresh_tokens SET revoked_at = now(), revoke_reason = 'logout'
      WHERE family_id = (SELECT family_id FROM refresh_tokens WHERE token_hash = $1)
        AND revoked_at IS NULL`,
    [hashToken(token)],
  );
}