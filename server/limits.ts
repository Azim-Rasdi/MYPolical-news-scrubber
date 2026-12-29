import { rateLimit } from 'express-rate-limit';

const WINDOW_MS = 10 * 60 * 1000;

/** Per-visitor limit for one group of routes. */
export function visitorLimit(maxPerWindow: number) {
  return rateLimit({
    windowMs: WINDOW_MS,
    limit: maxPerWindow,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    message: { error: 'Too many requests. Please wait a few minutes and try again.' },
  });
}

function wholeNumber(raw: string | undefined, fallback: number): number {
  return raw && /^\d+$/.test(raw.trim()) ? Number(raw) : fallback;
}

/**
 * Proxies to trust for the visitor's IP. Cloud Run (K_SERVICE is set) adds one.
 * Trusting too many lets visitors fake their IP; too few makes them share one limit.
 */
export function trustedProxyHops(env: NodeJS.ProcessEnv = process.env): number {
  return wholeNumber(env.TRUST_PROXY_HOPS, env.K_SERVICE ? 1 : 0);
}

/** Server-wide ceiling on Gemini calls, whoever makes them. */
export class HourlyBudget {
  private windowStart = 0;
  private used = 0;
  readonly max: number;

  constructor(max: number) {
    this.max = max;
  }

  private roll(now: number): void {
    if (now - this.windowStart >= 60 * 60 * 1000) {
      this.windowStart = now;
      this.used = 0;
    }
  }

  isSpent(now = Date.now()): boolean {
    this.roll(now);
    return this.used >= this.max;
  }

  spend(now = Date.now()): void {
    this.roll(now);
    this.used += 1;
  }

  /** Give back a call that Gemini refused. */
  refund(): void {
    this.used = Math.max(0, this.used - 1);
  }
}

export function geminiHourlyMax(env: NodeJS.ProcessEnv = process.env): number {
  return wholeNumber(env.GEMINI_MAX_CALLS_PER_HOUR, 200);
}
