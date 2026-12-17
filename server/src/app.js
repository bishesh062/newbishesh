/**
 * Builds the Express application (without starting a server), so tests can import it directly.
 */
import express from 'express';
import helmet from 'helmet';
import cors from 'cors';
import cookieParser from 'cookie-parser';
import { env } from './config/env.js';
import { requestContext } from './common/middleware/requestContext.js';
import { sanitizeBody } from './common/middleware/sanitize.js';
import { apiLimiter } from './common/middleware/rateLimit.js';
import { errorHandler, notFoundHandler } from './common/middleware/errorHandler.js';
import { serveClient } from './common/middleware/serveClient.js';
import { buildApiRouter } from './routes.js';

export function createApp() {
  const app = express();

  app.disable('x-powered-by');
  // Behind a reverse proxy (Render, Nginx...), trust it so req.ip and secure cookies work.
  const trust = env.TRUST_PROXY === 'false' ? false : env.TRUST_PROXY === 'true' ? true : Number(env.TRUST_PROXY);
  app.set('trust proxy', Number.isNaN(trust) ? false : trust);

  app.use(requestContext);
  app.use(helmet({ crossOriginResourcePolicy: { policy: 'same-site' } }));
  app.use(
    cors({
      origin(origin, callback) {
        // Requests without an Origin (curl, server-to-server, same-origin) are allowed through;
        // authentication still applies to every protected route.
        if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: true,
      exposedHeaders: ['X-Request-Id', 'RateLimit', 'RateLimit-Policy'],
    }),
  );
  app.use(express.json({ limit: '200kb' }));
  app.use(express.urlencoded({ extended: false, limit: '50kb' }));
  app.use(cookieParser());
  app.use(sanitizeBody);

  app.use('/api', apiLimiter, buildApiRouter());
  app.use('/api', notFoundHandler);
  if (env.CLIENT_DIST_DIR) app.use(serveClient(env.CLIENT_DIST_DIR, { tileOrigin: env.MAP_TILE_ORIGIN }));
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
