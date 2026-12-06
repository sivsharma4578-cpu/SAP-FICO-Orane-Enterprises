import express from 'express';
import { createFicoApp } from '../src/server/createApp.ts';

const ficoApp = createFicoApp();

// Vercel Serverless Function entry point for all /api/* requests.
// Normalizes req.url in case a rewrite strips the /api prefix.
const vercelHandler = express();
vercelHandler.use((req, _res, next) => {
  if (req.url && !req.url.startsWith('/api')) {
    req.url = `/api${req.url.startsWith('/') ? req.url : `/${req.url}`}`;
  }
  next();
});
vercelHandler.use(ficoApp);

export default vercelHandler;
