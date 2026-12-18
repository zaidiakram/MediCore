import pg from 'pg';
import { config } from './env.js';
import { logger } from './logger.js';

if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env');
}

// Return DATE columns as plain 'YYYY-MM-DD' text (avoids timezone shifting of birth dates)
pg.types.setTypeParser(1082, (value) => value);

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 30000,
  statement_timeout: 10000,
});

pool.on('error', (err) => logger.error({ err }, 'Unexpected database pool error'));