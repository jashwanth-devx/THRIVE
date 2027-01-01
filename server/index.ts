import express from 'express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import fs from 'node:fs';
import path from 'node:path';
import { APP_URL, IS_PROD, NODE_ENV, PORT, ROOT_DIR } from './config';
import { errorHandler, HttpError } from './lib/http';
import { attachMember, logSecurity } from './lib/auth';
import { rateLimit } from './lib/rateLimit';
import { seedDatabase } from './seed';
import { finalizeDuePeriods } from './lib/finance';
import { authRouter } from './routes/auth';
import { publicRouter } from './routes/public';
import { proofsRouter, transactionsRouter } from './routes/transactions';
import {
  achievementsRouter,
  activitiesRouter,
  communityRouter,
  goalsRouter,
  notificationsRouter,
  projectsRouter,
  searchRouter,
  tasksRouter,
} from './routes/workspace';
import { insightsRouter } from './routes/insights';
import { adminRouter } from './routes/admin';
import { budgetsRouter, habitsRouter, recurringRouter } from './routes/planning';

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);

app.use(
  helmet({
    // The app must be embeddable in the Freebuff preview panel. API responses are not frameable content.
    frameguard: false,
    crossOriginEmbedderPolicy: false,
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        defaultSrc: ["'self'"],
        scriptSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        fontSrc: ["'self'", 'data:'],
        connectSrc: ["'self'"],
        frameSrc: ["'self'", 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'self'"],
        formAction: ["'self'"],
        frameAncestors: ["*"],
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
  if (origin) {
    let allowed = false;
    try {
      const originHost = new URL(origin).host;
      const host = String(req.headers['x-forwarded-host'] || req.headers.host || '');
      allowed = originHost === host || origin.replace(/\/$/, '') === APP_URL.replace(/\/$/, '');
      if (!allowed && !IS_PROD) allowed = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
    } catch {
      allowed = false;
    }
    if (!allowed) {
      logSecurity(req.member?.id, 'csrf_blocked', `Origin ${origin} did not match host ${req.headers.host}`, req.ip);
      res.status(403).json({ error: 'Request origin is not allowed.', code: 'BAD_ORIGIN' });
      return;
    }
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

app.use('/api/auth', authRouter);
app.use('/api/public', publicRouter);
app.use('/api/transactions', transactionsRouter);
app.use('/api/proofs', proofsRouter);
app.use('/api/projects', projectsRouter);
app.use('/api/tasks', tasksRouter);
app.use('/api/activities', activitiesRouter);
app.use('/api/goals', goalsRouter);
app.use('/api/habits', habitsRouter);
app.use('/api/budgets', budgetsRouter);
app.use('/api/recurring-expenses', recurringRouter);
app.use('/api/achievements', achievementsRouter);
app.use('/api/community', communityRouter);
app.use('/api/notifications', notificationsRouter);
app.use('/api/search', searchRouter);
app.use('/api/admin', adminRouter);
app.use('/api', insightsRouter);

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
  await seedDatabase();
  console.log('[thrive] database ready');
  // Test suites can skip the startup archive sweep because their demo seed spans
  // many weeks and each remote finalization is slow; normal servers keep it on.
  if (process.env.SKIP_STARTUP_FINALIZE !== 'true') finalizeDuePeriods();
  console.log('[thrive] leaderboard periods checked');
  // Finalize ended competition periods even when nobody opens the leaderboard.
  const timer = setInterval(() => {
    try {
      finalizeDuePeriods();
    } catch (error) {
      console.error('[leaderboard] periodic finalize failed', error);
    }
  }, 30 * 60 * 1000);
  timer.unref();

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
