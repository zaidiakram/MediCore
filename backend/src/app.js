import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import pinoHttp from 'pino-http';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { requestId } from './middleware/requestId.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';

// db is passed in, so tests can use a fake database.
export function createApp({ db }) {
  const app = express();

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.frontendUrl, credentials: true }));
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  app.use(express.json({ limit: '100kb' }));

  // Liveness: is the process running?
  app.get('/health', (req, res) => {
    res.json({ status: 'ok' });
  });

  // Readiness: can we serve traffic? (database reachable)
  app.get('/ready', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ready', checks: { database: 'up' } });
    } catch (err) {
      req.log.warn({ err }, 'Database not reachable');
      res.status(503).json({ status: 'not_ready', checks: { database: 'down' } });
    }
  });

  // API v1 (modules are added here in the next steps)
  app.get('/api/v1', (req, res) => {
    res.json({ data: { name: 'MediCore API', version: 'v1' } });
  });

  app.use(notFound);
  app.use(errorHandler);
  return app;
}