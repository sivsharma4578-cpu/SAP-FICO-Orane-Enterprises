import express from 'express';
import { createFicoApp } from '../src/server/createApp.js';

let cachedApp: express.Express | null = null;

function normalizeVercelRequestUrl(rawUrl: string | undefined): string {
  if (!rawUrl) return '/api/health';

  const parsed = new URL(rawUrl, 'http://localhost');
  const routeParam = parsed.searchParams.get('__route');

  if (routeParam !== null) {
    parsed.searchParams.delete('__route');
    const cleanRoute = routeParam.replace(/^\/+/, '');
    const remainingQuery = parsed.searchParams.toString();
    const basePath = cleanRoute ? `/api/${cleanRoute}` : '/api';
    return remainingQuery ? `${basePath}?${remainingQuery}` : basePath;
  }

  // Fallback normalization if invoked directly without __route query param
  if (!parsed.pathname.startsWith('/api')) {
    const cleanPath = parsed.pathname.replace(/^\/+/, '');
    const qs = parsed.search;
    return `/api/${cleanPath}${qs}`;
  }

  return rawUrl;
}

function getVercelApp(): express.Express {
  if (!cachedApp) {
    const ficoApp = createFicoApp();
    const wrapper = express();
    wrapper.use((req, _res, next) => {
      req.url = normalizeVercelRequestUrl(req.url);
      next();
    });
    wrapper.use(ficoApp);
    cachedApp = wrapper;
  }
  return cachedApp;
}

export default function handler(req: express.Request, res: express.Response): void {
  try {
    const app = getVercelApp();
    app(req, res);
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Accounting engine initialization error.';
    if (!res.headersSent) {
      res.status(500).json({ ok: false, error: message });
    }
  }
}
