import { createApp } from './app.js';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { pool } from './config/db.js';

const app = createApp({ db: pool });

const server = app.listen(config.port, () => {
  logger.info(`MediCore API running on http://localhost:${config.port}`);
});

// Graceful shutdown: finish open requests, close DB, then exit.
function shutdown(signal) {
  logger.info({ signal }, 'Shutting down');
  server.close(async () => {
    await pool.end();
    logger.info('Shutdown complete');
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10000).unref(); // force exit after 10s
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));