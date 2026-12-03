/**
 * Editable text of a report (pure, tested in tests/report-sections.test.ts).
 *
 * The AI summary is markdown with fixed "##" headings (see SECTION_CORE and
 * SECTION_RECS in lib/providers/openrouter/real.ts). `parseSummary` splits it
 * into ordered blocks so staff can correct each part; `joinSummary` turns the
 * blocks back into the same markdown the PDF and preview already render.
 *
 * Staff may change text and notes only. Numbers live in Report.snapshot.
 *
 * Report.sections (JSON) holds `ReportSectionsEdit`:
 *  - blocks: the corrected AI blocks in order, or null while the AI text is
 *    untouched (the AI summary is then rendered as is).
 *  - notes: a team note per module, printed under that module's numbers.
 *  - hiddenModules: module pages left out of the PDF and preview.
 */
import { z } from "zod";

export const REPORT_MODULES = ["SOCIAL", "SEO", "ADS"] as const;
export type ReportModuleKey = (typeof REPORT_MODULES)[number];

/** Known headings → stable keys. Anything else becomes `custom-<n>`. */
const KNOWN_HEADINGS: Record<string, string> = {
  "ringkasan eksekutif": "summary",
  "sorotan performa": "highlights",
  "area perbaikan": "findings",
  "peluang kata kunci": "keywords",
  "alokasi anggaran": "budget",
  "rekomendasi 30 hari": "actionPlan",
};

/** The block whose body is a numbered list, edited item by item. */
export const ACTION_PLAN_KEY = "actionPlan";
/** Text before the first heading, if the model wrote any. */
export const INTRO_KEY = "intro";

export const MAX_BLOCK_BODY = 6000;
export const MAX_ACTION_ITEMS = 10;
export const MAX_NOTE = 2000;

export const summaryBlockSchema = z.object({
  key: z.string().trim().min(1).max(40),
  title: z.string().trim().max(120),
  body: z.string().max(MAX_BLOCK_BODY),
  /** Only for the action plan block. */
  items: z.array(z.string().max(600)).max(MAX_ACTION_ITEMS).optional(),
  hidden: z.boolean(),
});
export type SummaryBlock = z.infer<typeof summaryBlockSchema>;

export const reportSectionsSchema = z.object({
  version: z.literal(1),
  blocks: z.array(summaryBlockSchema).max(30).nullable(),
  notes: z.partialRecord(z.enum(REPORT_MODULES), z.string().max(MAX_NOTE)),
  hiddenModules: z.array(z.enum(REPORT_MODULES)),
});
export type ReportSectionsEdit = z.infer<typeof reportSectionsSchema>;

export const EMPTY_SECTIONS: ReportSectionsEdit = { version: 1, blocks: null, notes: {}, hiddenModules: [] };

/** Report.sections from the DB; anything unreadable counts as "no edits". */
export function readSections(json: unknown): ReportSectionsEdit {
  const parsed = reportSectionsSchema.safeParse(json);
  return parsed.success ? parsed.data : EMPTY_SECTIONS;
}

const HEADING = /^#{1,3}\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;
const BULLET = /^\s*[-*•]\s+(.*)$/;

function keyFor(title: string, customIndex: () => number): string {
  const known = KNOWN_HEADINGS[title.trim().toLowerCase().replace(/\*\*/g, "").replace(/:$/, "")];
  return known ?? `custom-${customIndex()}`;
}

function trimBlankLines(lines: string[]): string[] {
  let start = 0;
  let end = lines.length;
  while (start < end && !lines[start]!.trim()) start++;
  while (end > start && !lines[end - 1]!.trim()) end--;
  return lines.slice(start, end);
}

/** Numbered (or bulleted) lines become items; a wrapped line joins the item above. */
export function parseActionItems(body: string): string[] {
  const items: string[] = [];
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = NUMBERED.exec(line) ?? BULLET.exec(line);
    if (m) items.push(m[1]!.trim());
    else if (items.length > 0) items[items.length - 1] = `${items[items.length - 1]} ${line}`;
    else items.push(line);
  }
  return items;
}

/** Split AI markdown into ordered blocks. Empty input gives no blocks. */
export function parseSummary(markdown: string | null | undefined): SummaryBlock[] {
  if (!markdown || !markdown.trim()) return [];
  const blocks: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } = { title: "", lines: [] };
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trimEnd();
    const h = HEADING.exec(line);
    if (h) {
      blocks.push(current);
      current = { title: h[1]!.trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  blocks.push(current);

  let custom = 0;
  const nextCustom = () => ++custom;
  const seen = new Set<string>();
  const out: SummaryBlock[] = [];
  for (const b of blocks) {
    const body = trimBlankLines(b.lines).join("\n");
    if (!b.title && !body) continue;
    let key = b.title ? keyFor(b.title, nextCustom) : INTRO_KEY;
    // A repeated heading keeps its text as its own block.
    if (seen.has(key)) key = `custom-${nextCustom()}`;
    seen.add(key);
    if (key === ACTION_PLAN_KEY) out.push({ key, title: b.title, body: "", items: parseActionItems(body), hidden: false });
    else out.push({ key, title: b.title, body, hidden: false });
  }
  return out;
}

function blockMarkdown(b: SummaryBlock): string {
  const body =
    b.items !== undefined
      ? b.items
          .map((s) => s.trim())
          .filter(Boolean)
          .map((s, i) => `${i + 1}. ${s}`)
          .join("\n")
      : b.body.trim();
  if (!b.title.trim()) return body;
  return body ? `## ${b.title.trim()}\n${body}` : `## ${b.title.trim()}`;
}

/** Visible blocks back to markdown; null when nothing is left to print. */
export function joinSummary(blocks: readonly SummaryBlock[]): string | null {
  const parts = blocks
    .filter((b) => !b.hidden)
    .filter((b) => (b.items !== undefined ? b.items.some((s) => s.trim()) : b.body.trim()) || b.title.trim())
    .map(blockMarkdown)
    .filter(Boolean);
  return parts.length > 0 ? parts.join("\n\n") : null;
}

/** Blocks the editor starts from: the saved corrections, else the AI text. */
export function editableBlocks(aiSummary: string | null, sections: ReportSectionsEdit): SummaryBlock[] {
  return sections.blocks ?? parseSummary(aiSummary);
}

/** The summary to print: corrected blocks win over the AI text. */
export function effectiveSummary(aiSummary: string | null, sections: ReportSectionsEdit): string | null {
  if (sections.blocks) return joinSummary(sections.blocks);
  return aiSummary && aiSummary.trim() ? aiSummary : null;
}

/** True when the blocks say the same as the AI text (so nothing needs storing). */
export function sameAsAi(aiSummary: string | null, blocks: readonly SummaryBlock[]): boolean {
  return JSON.stringify(normalize(blocks)) === JSON.stringify(normalize(parseSummary(aiSummary)));
}

function normalize(blocks: readonly SummaryBlock[]) {
  return blocks.map((b) => ({
    key: b.key,
    title: b.title.trim(),
    body: b.body.trim(),
    items: b.items?.map((s) => s.trim()).filter(Boolean),
    hidden: b.hidden,
  }));
}

/** Notes trimmed, empty ones dropped. */
export function cleanNotes(notes: Partial<Record<ReportModuleKey, string>>): Partial<Record<ReportModuleKey, string>> {
  const out: Partial<Record<ReportModuleKey, string>> = {};
  for (const m of REPORT_MODULES) {
    const v = notes[m]?.trim();
    if (v) out[m] = v;
  }
  return out;
}
