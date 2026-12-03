/**
 * Default report title from its period (pure, tested in tests/report-title.test.ts).
 * Dates are UTC midnight like every @db.Date in the app.
 *
 *   one calendar month → "Laporan November 2026"
 *   same month         → "Laporan 3–9 Nov 2026"
 *   same year          → "Laporan 5 Nov–2 Des 2026"
 *   across years       → "Laporan 29 Des 2026–4 Jan 2027"
 *   one day            → "Laporan 5 Nov 2026"
 */
import type { DateRange } from "@/lib/dates";

const MONTH_LONG = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];
const MONTH_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** True when the range covers exactly the 1st to the last day of one month. */
export function isWholeMonth(range: DateRange): boolean {
  const { from, to } = range;
  if (from.getUTCDate() !== 1) return false;
  if (from.getUTCFullYear() !== to.getUTCFullYear() || from.getUTCMonth() !== to.getUTCMonth()) return false;
  const lastDay = new Date(Date.UTC(to.getUTCFullYear(), to.getUTCMonth() + 1, 0)).getUTCDate();
  return to.getUTCDate() === lastDay;
}

/** "5 Nov–2 Des 2026", or "November 2026" for one whole month. */
export function reportPeriodText(range: DateRange): string {
  const { from, to } = range;
  const fy = from.getUTCFullYear();
  const ty = to.getUTCFullYear();
  const fm = from.getUTCMonth();
  const tm = to.getUTCMonth();
  const fd = from.getUTCDate();
  const td = to.getUTCDate();
  if (isWholeMonth(range)) return `${MONTH_LONG[fm]} ${fy}`;
  if (fy === ty && fm === tm && fd === td) return `${fd} ${MONTH_SHORT[fm]} ${fy}`;
  if (fy === ty && fm === tm) return `${fd}–${td} ${MONTH_SHORT[tm]} ${ty}`;
  if (fy === ty) return `${fd} ${MONTH_SHORT[fm]}–${td} ${MONTH_SHORT[tm]} ${ty}`;
  return `${fd} ${MONTH_SHORT[fm]} ${fy}–${td} ${MONTH_SHORT[tm]} ${ty}`;
}

export function defaultReportTitle(range: DateRange): string {
  return `Laporan ${reportPeriodText(range)}`;
}
