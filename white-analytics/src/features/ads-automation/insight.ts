/**
 * Automatic client analysis (called from the daily job). `Client.autoInsight`
 * picks the cadence; the pure plan in ./auto-insight-schedule decides whether
 * today is a run day and which modules are due. Each due module goes through
 * the report insight path (`generateInsightCore`), so the result is cached in
 * AiInsight and shows up in Laporan → Analisa AI for that period.
 *
 * Modules without data in the period are skipped, and so are modules whose
 * insight for the period already exists or is still fresh. Without an AI key a
 * real client is skipped with a reason instead of getting mock text; demo
 * clients get the deterministic mock as everywhere else.
 */
import "server-only";
import { db } from "@/lib/db";
import { previousRange, toISODate } from "@/lib/dates";
import { inDemoMode, runInDemoMode } from "@/lib/demo-mode";
import { clientAudience, notify } from "@/lib/notify";
import { isOpenRouterConfigured } from "@/lib/providers/openrouter";
import { generateInsightCore } from "@/features/reports/create-core";
import { getOverviewAds, getOverviewSeo, getOverviewSocial } from "@/features/overview/queries";
import { periodLabel } from "./lib";
import {
  AUTO_INSIGHT_MODULES,
  dueRun,
  planAutoInsights,
  type AutoInsightModule,
  type InsightCadence,
  type SkipReason,
} from "./auto-insight-schedule";
import { ai } from "./auto-insight-strings";

export type AutoInsightRun = {
  status: "off" | "not-due" | "no-ai" | "done";
  period?: { from: string; to: string };
  generated: AutoInsightModule[];
  skipped: { module: AutoInsightModule; reason: SkipReason }[];
  failed: { module: AutoInsightModule; error: string }[];
  model?: string;
  /** One-line summary for the daily sync log. */
  message?: string;
};

const errText = (e: unknown) => (e instanceof Error ? e.message : String(e));

function skippedText(skipped: AutoInsightRun["skipped"]): string {
  if (skipped.length === 0) return "";
  return `${ai.job.skipped}: ${skipped.map((s) => `${ai.moduleLabel[s.module]} (${ai.job.reason[s.reason]})`).join(", ")}`;
}

export async function ensureAutoInsights(opts: { clientId: string; now?: Date }): Promise<AutoInsightRun> {
  const now = opts.now ?? new Date();
  const client = await db.client.findUnique({
    where: { id: opts.clientId },
    select: { id: true, slug: true, name: true, isDemo: true, autoInsight: true },
  });
  const empty = { generated: [], skipped: [], failed: [] };
  if (!client) return { status: "off", ...empty };
  const cadence = client.autoInsight as InsightCadence;
  if (cadence === "OFF") return { status: "off", ...empty };
  if (!dueRun(cadence, now)) return { status: "not-due", ...empty };
  return runInDemoMode(client.isDemo || inDemoMode(), () => runDue(client, cadence, now));
}

async function runDue(
  client: { id: string; slug: string; name: string },
  cadence: Exclude<InsightCadence, "OFF">,
  now: Date,
): Promise<AutoInsightRun> {
  const due = dueRun(cadence, now)!;
  const period = due.period;
  const previous = previousRange(period);
  const [social, seo, ads, existing] = await Promise.all([
    getOverviewSocial(client.id, period, previous),
    getOverviewSeo(client.id, period, previous),
    getOverviewAds(client.id, period, previous),
    db.aiInsight.findMany({
      where: { clientId: client.id, module: { in: AUTO_INSIGHT_MODULES }, createdAt: { gte: period.from } },
      select: { module: true, dateFrom: true, dateTo: true, createdAt: true },
    }),
  ]);
  const plan = planAutoInsights({
    cadence,
    now,
    available: { SOCIAL: social.hasData, SEO: seo.hasData, ADS: ads.hasData },
    existing,
  });
  if (plan.status !== "due") return { status: plan.status, generated: [], skipped: [], failed: [] };

  const iso = { from: toISODate(period.from), to: toISODate(period.to) };
  const label = periodLabel(cadence, period);
  const todo = plan.modules.filter((m) => m.action === "generate").map((m) => m.module);
  const skipped = plan.modules.flatMap((m) =>
    m.action === "skip" ? [{ module: m.module, reason: m.reason }] : [],
  );
  if (todo.length === 0) return { status: "done", period: iso, generated: [], skipped, failed: [] };

  if (!inDemoMode() && !isOpenRouterConfigured()) {
    const message = `${ai.job.skipped}: ${ai.job.noAi} · ${label}`;
    const at = new Date();
    await db.syncJob.create({
      data: {
        clientId: client.id,
        kind: "AUTO_INSIGHT",
        status: "SUCCESS",
        startedAt: at,
        finishedAt: at,
        message,
      },
    });
    return { status: "no-ai", period: iso, generated: [], skipped, failed: [], message };
  }

  const job = await db.syncJob.create({
    data: { clientId: client.id, kind: "AUTO_INSIGHT", status: "RUNNING" },
  });
  const generated: AutoInsightModule[] = [];
  const failed: AutoInsightRun["failed"] = [];
  let model: string | undefined;
  try {
    for (const mod of todo) {
      try {
        const res = await generateInsightCore({
          clientId: client.id,
          clientName: client.name,
          module: mod,
          range: period,
          language: "id",
        });
        generated.push(mod);
        model = res.model;
      } catch (e) {
        failed.push({ module: mod, error: errText(e) });
      }
    }

    if (generated.length > 0) {
      await notify(await clientAudience(client.id), {
        type: "AUTO_INSIGHT",
        title: ai.notif.title,
        body: ai.notif.body(generated.map((m) => ai.moduleLabel[m]).join(", "), label),
        href: `/clients/${client.slug}/reports?tab=insight&from=${iso.from}&to=${iso.to}`,
        clientId: client.id,
      });
    }

    const parts = [generated.map((m) => ai.moduleLabel[m]).join(", "), label, skippedText(skipped)].filter(
      Boolean,
    );
    const message = `${parts.join(" · ")}${model === "mock" ? " (mock)" : ""}`.slice(0, 900);
    const error = failed.length
      ? failed
          .map((f) => `${ai.moduleLabel[f.module]}: ${f.error}`)
          .join("; ")
          .slice(0, 900)
      : null;
    await db.syncJob.update({
      where: { id: job.id },
      data: { status: generated.length === 0 ? "FAILED" : "SUCCESS", finishedAt: new Date(), message, error },
    });
    return { status: "done", period: iso, generated, skipped, failed, model, message };
  } catch (e) {
    await db.syncJob.update({
      where: { id: job.id },
      data: { status: "FAILED", finishedAt: new Date(), error: errText(e).slice(0, 900) },
    });
    throw e;
  }
}
