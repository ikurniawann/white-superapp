/** Date helpers shared by the ads adapters. Pure. */

const DAY_MS = 86_400_000;

/** Split an inclusive ISO range (YYYY-MM-DD) into windows of at most `maxDays` days. */
export function splitDateRange(since: string, until: string, maxDays: number): { since: string; until: string }[] {
  const from = Date.parse(`${since}T00:00:00Z`);
  const to = Date.parse(`${until}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || from > to || maxDays < 1) return [];
  const out: { since: string; until: string }[] = [];
  for (let start = from; start <= to; start += maxDays * DAY_MS) {
    const end = Math.min(to, start + (maxDays - 1) * DAY_MS);
    out.push({ since: new Date(start).toISOString().slice(0, 10), until: new Date(end).toISOString().slice(0, 10) });
  }
  return out;
}

/** Inclusive range of the last `n` days ending today (UTC). */
export function lastDays(n: number, now: Date = new Date()): { since: string; until: string } {
  const since = new Date(now.getTime() - (n - 1) * DAY_MS);
  return { since: since.toISOString().slice(0, 10), until: now.toISOString().slice(0, 10) };
}
