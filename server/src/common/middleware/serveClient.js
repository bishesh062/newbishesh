/**
 * Serves the built web app (client/dist) from the API process, when CLIENT_DIST_DIR is set.
 *  - /assets/* have content hashes in their names, so browsers may cache them for a year;
 *  - index.html is never cached, so a new release is picked up on the next visit;
 *  - any other GET for a page (not /api, not a file) returns index.html: the app's router takes over.
 * Pages get a Content-Security-Policy that allows map tiles from one origin (MAP_TILE_ORIGIN,
 * tile.openstreetmap.org by default) and nothing else from outside.
 */
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import helmet from 'helmet';

export const TILE_ORIGIN = 'https://tile.openstreetmap.org';

export function serveClient(dir, { tileOrigin = TILE_ORIGIN } = {}) {
  const distDir = path.resolve(dir);
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) {
    throw new Error(`CLIENT_DIST_DIR is set to "${distDir}", but it has no index.html. Run \`npm run build\` first.`);
  }
  const router = Router();
  router.use(
    helmet.contentSecurityPolicy({
      directives: {
        defaultSrc: ["'self'"],
        imgSrc: ["'self'", 'data:', 'blob:', tileOrigin],
        connectSrc: ["'self'"],
        workerSrc: ["'self'"],
        objectSrc: ["'none'"],
        frameAncestors: ["'self'"],
      },
    }),
  );
  router.use(
    '/assets',
    express.static(path.join(distDir, 'assets'), { immutable: true, maxAge: '365d', index: false, fallthrough: false }),
    // A missing asset (an old build's file name) is an ordinary 404, not a server error.
    (err, req, res, next) => (err.status === 404 || err.statusCode === 404 ? res.status(404).end() : next(err)),
  );
  router.use(express.static(distDir, { index: false, maxAge: 0, setHeaders: (res) => res.setHeader('Cache-Control', 'no-cache') }));
  router.get(/.*/, (req, res, next) => {
    if (req.path.startsWith('/api/') || path.extname(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
  return router;
}
