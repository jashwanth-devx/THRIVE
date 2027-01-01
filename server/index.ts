import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { APP_URL, IS_PROD, NODE_ENV, PORT, ROOT_DIR, SEED } from './config';
import { errorHandler, HttpError } from './lib/http';
import { attachMember } from './lib/auth';
import { rateLimit } from './lib/rateLimit';
import { seedDatabase } from './seed';
import { authRouter } from './routes/auth';
import { lifeRouter } from './routes/life';
import { spotifyRouter } from './routes/spotify';


const app = express();
app.disable('x-powered-by');
app.set('trust proxy', Number(process.env.TRUST_PROXY_HOPS || 0));

app.use(
  helmet({
    frameguard: { action: 'sameorigin' },
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:', 'https://i.scdn.co', 'https://mosaic.scdn.co'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", 'blob:', 'https://open.spotify.com'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["'self'"],
        upgradeInsecureRequests: IS_PROD ? [] : null,
      },
    },
  })
);

app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
app.use(cookieParser());
app.use(attachMember);

// Same-origin CSRF guard for state-changing requests. SameSite=Lax cookies add a second layer.
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) {
    next();
    return;
  }
  const origin = req.headers.origin;
  const allowed = !!origin && (origin === new URL(APP_URL).origin ||
    (!IS_PROD && /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)));
  if (!allowed) {
    res.status(403).json({error:'Request origin is not allowed.',code:'BAD_ORIGIN'});
    return;
  }
  // Broad write throttle in addition to the stricter auth limits.
  const limit = rateLimit(`write:${req.ip}`, 900, 60 * 1000);
  if (!limit.allowed) {
    res.setHeader('Retry-After', String(limit.retryAfterSec));
    res.status(429).json({ error: 'Too many requests. Slow down for a moment.', code: 'RATE_LIMITED' });
    return;
  }
  next();
});

app.set('etag', false);
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, service: 'thrive-api', time: new Date().toISOString(), env: NODE_ENV });
});

app.use('/api/auth', (req,res,next) => {
  const allowed = new Set(['POST /login','POST /join','POST /logout','GET /me','GET /google','GET /google/callback','POST /change-password']);
  if (!allowed.has(req.method+' '+req.path)) { res.status(404).json({error:'Route not found.'}); return; }
  next();
}, authRouter);
app.use('/api/life', lifeRouter);
app.use('/api/spotify', spotifyRouter);
app.use('/api', (_req, _res, next) => {
  next(new HttpError(404, 'API route not found.', 'NOT_FOUND'));
});

// Serve the built React app and support client-side routing.
const distDir = path.join(ROOT_DIR, 'dist');
const indexFile = path.join(distDir, 'index.html');
if (fs.existsSync(indexFile)) {
  app.use(
    express.static(distDir, {
      index: false,
      setHeaders: (res, filePath) => {
        if (filePath.includes(`${path.sep}assets${path.sep}`)) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        } else {
          res.setHeader('Cache-Control', 'no-cache');
        }
      },
    })
  );
  app.get('*', (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(indexFile);
  });
} else {
  app.get('/', (_req, res) => {
    res.status(200).type('text/plain').send('THRIVE API is running. Build the frontend with "npm run build".');
  });
}

app.use(errorHandler);

async function start() {
  console.log('[thrive] starting server');
  const { get } = await import('./db');
  get('SELECT 1 AS ready');
  if (IS_PROD && get<{count:number}>("SELECT count(*) AS count FROM profiles WHERE status='active' AND lower(email) LIKE '%.local'")?.count) {
    throw new Error('Production launch blocked until active .local accounts are reviewed and secured.');
  }
  if (!IS_PROD && process.env.ENABLE_DEV_SEED === 'true') await seedDatabase();
  console.log('[thrive] database ready');
  // Legacy competitions remain in the database without scheduled mutation.
  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[thrive] ${NODE_ENV} server listening on http://0.0.0.0:${PORT}`);
  });
  server.on('error', (error) => {
    console.error('[thrive] server error', error);
    process.exitCode = 1;
  });
}

start().catch((error) => {
  console.error('[thrive] failed to start', error);
  process.exit(1);
});
