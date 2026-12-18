import pg from 'pg';
import { config } from './env.js';
import { logger } from './logger.js';

if (!config.databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env');
}

export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 10,
  connectionTimeoutMillis: 5000, // do not wait forever for a connection
  idleTimeoutMillis: 30000,
  statement_timeout: 10000,      // stop very slow queries
});

pool.on('error', (err) => logger.error({ err }, 'Unexpected database pool error'));