const DAY_MS = 24 * 60 * 60 * 1000;
export const MAX_SPAN_DAYS = 366;

/** A real calendar date in YYYY-MM-DD form, or null. */
export function parseDay(raw: unknown): string | null {
  if (typeof raw !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null;
  const date = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(raw) ? raw : null;
}

/** Defaults to the last 30 days, puts reversed dates in order and caps the span. */
export function resolveDateRange(rawStart: unknown, rawEnd: unknown, now = Date.now()): { dateStart: string; dateEnd: string } {
  const day = (ms: number): string => new Date(ms).toISOString().slice(0, 10);
  let dateEnd = parseDay(rawEnd) ?? day(now);
  let dateStart = parseDay(rawStart) ?? day(Date.parse(dateEnd) - 30 * DAY_MS);
  if (dateStart > dateEnd) [dateStart, dateEnd] = [dateEnd, dateStart];
  const earliest = day(Date.parse(dateEnd) - MAX_SPAN_DAYS * DAY_MS);
  return { dateStart: dateStart < earliest ? earliest : dateStart, dateEnd };
}

export function toIsoDate(raw: unknown): string | null {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  // JavaScript does not know Malaysian time by its abbreviation.
  const parsed = new Date(raw.trim().replace(/\s*\bMYT$/i, ' +0800'));
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}
