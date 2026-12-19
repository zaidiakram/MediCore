import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import pinoHttp from 'pino-http';
import { config } from './config/env.js';
import { logger } from './config/logger.js';
import { requestId } from './middleware/requestId.js';
import { notFound, errorHandler } from './middleware/errorHandler.js';
import { createAuthRouter } from './modules/auth/auth.routes.js';
import { createPatientsRouter } from './modules/patients/patients.routes.js';
import { createStaffRouter } from './modules/staff/staff.routes.js';
import { createAppointmentsRouter } from './modules/appointments/appointments.routes.js';
import { createCareRouter } from './modules/care/care.routes.js';
import { createBillingRouter } from './modules/billing/billing.routes.js';
import { createWaitlistRouter } from './modules/waitlist/waitlist.routes.js';
import { createLabsRouter } from './modules/labs/labs.routes.js';
import { createConsentRouter } from './modules/consent/consent.routes.js';

// db is passed in, so tests can use a fake or a real database.
export function createApp({ db }) {
  const app = express();
  app.locals.db = db;

  app.disable('x-powered-by');
  app.use(helmet());
  app.use(cors({ origin: config.frontendUrl, credentials: true }));
  app.use(requestId);
  app.use(pinoHttp({ logger, genReqId: (req) => req.id }));
  app.use(express.json({ limit: '100kb' }));
  app.use(cookieParser());

  app.get('/health', (req, res) => res.json({ status: 'ok' }));

  app.get('/ready', async (req, res) => {
    try {
      await db.query('SELECT 1');
      res.json({ status: 'ready', checks: { database: 'up' } });
    } catch (err) {
      req.log.warn({ err }, 'Database not reachable');
      res.status(503).json({ status: 'not_ready', checks: { database: 'down' } });
    }
  });

  app.get('/api/v1', (req, res) => res.json({ data: { name: 'MediCore API', version: 'v1' } }));
  app.use('/api/v1/auth', createAuthRouter());
  app.use('/api/v1/patients', createPatientsRouter());
  app.use('/api/v1/appointments', createAppointmentsRouter());
  app.use('/api/v1', createStaffRouter());
  app.use('/api/v1', createLabsRouter());     // lab orders and results
  app.use('/api/v1', createConsentRouter());  // patient consents
  app.use('/api/v1', createBillingRouter());  // invoices and sandbox payments
  app.use('/api/v1', createWaitlistRouter()); // waiting list
  app.use('/api/v1', createCareRouter());     // check-in, encounters, diagnoses, prescriptions   // /departments, /doctors, /doctors/:id/availability

  app.use(notFound);
  app.use(errorHandler);
  return app;
}