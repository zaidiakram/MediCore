// All settings come from environment variables (.env locally).
const nodeEnv = process.env.NODE_ENV ?? 'development';
const isTest = nodeEnv === 'test';

export const config = {
  env: nodeEnv,
  port: Number(process.env.BACKEND_PORT ?? 4000),
  databaseUrl: process.env.DATABASE_URL,
  frontendUrl: process.env.FRONTEND_URL ?? 'http://localhost:3000',
  logLevel: isTest ? 'silent' : (process.env.LOG_LEVEL ?? 'info'),
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET,
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN ?? '15m',
    refreshDays: Number(process.env.REFRESH_TOKEN_DAYS ?? 7),
  },
};

// Called on server start: refuse to run with a weak secret.
export function assertConfig() {
  const s = config.jwt.accessSecret;
  if (!s || s === 'change_me' || s.length < 32) {
    throw new Error('JWT_ACCESS_SECRET must be a random value of at least 32 characters');
  }
}