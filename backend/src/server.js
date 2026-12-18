import { config, assertConfig } from './config/env.js';
import { logger } from './config/logger.js';

assertConfig(); // stop early if secrets are missing or weak

const { pool } = await import('./config/db.js');
const { createApp } = await import('./app.js');

const app = createApp({ db: pool });

const server = app.listen(config.port, () => {
  logger.info(`MediCore API running on http://localhost:${config.port}`);
});

function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await pool.end();
    logger.info('Shutdown complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref();
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));