import type { NextFunction, Request, Response } from 'express';

// Origins the packaged apps load from: Tauri (Windows, other desktops) and Capacitor (Android).
const APP_ORIGINS = ['http://tauri.localhost', 'https://tauri.localhost', 'tauri://localhost', 'https://localhost'];

/** Lets the packaged apps, plus any origins in ALLOWED_ORIGINS, call the API. */
export function allowAppOrigins(extra = process.env.ALLOWED_ORIGINS ?? '') {
  const allowed = new Set([...APP_ORIGINS, ...extra.split(',').map((o) => o.trim().replace(/\/$/, '')).filter(Boolean)]);
  return (req: Request, res: Response, next: NextFunction): void => {
    res.vary('Origin');
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
      res.setHeader('Access-Control-Max-Age', '600');
    }
    if (req.method === 'OPTIONS') {
      res.sendStatus(204);
      return;
    }
    next();
  };
}
