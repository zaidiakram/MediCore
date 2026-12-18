import pino from 'pino';
import { config } from './env.js';

// Structured JSON logs. Secrets in headers are hidden.
export const logger = pino({
  level: config.logLevel,
  redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
});