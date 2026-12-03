"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { formatDate } from "@/lib/format";
import {
  approveCampaignDraft,
  deleteCampaignDraft,
  markCampaignReady,
  saveCampaignDraft,
  submitCampaignDraft,
  suggestCampaignWithAi,
  suggestFullCampaignWithAi,
} from "@/features/campaigns/actions";
import { exportCampaignCsvAction, saveCampaignTemplate } from "@/features/campaigns/actions-templates";
import {
  OBJECTIVE_DEFAULTS,
  scheduleDays,
  type AdPlatformKey,
  type DraftStatus,
} from "@/features/campaigns/lib";
import { adSetDailyBudgets } from "@/features/campaigns/adsets";
import { allDraftIssues, preflightChecklist, preflightBlockers } from "@/features/campaigns/preflight";
import { forecastResults, type HistoryRow } from "@/features/campaigns/forecast";
import type { BuilderAdAccount, BuilderBrand, BuilderImage, DraftDTO } from "@/features/campaigns/queries";
import type { BuilderGate } from "@/features/campaigns/writers/types";
import { c, objectiveLabel } from "@/features/campaigns/strings";
import {
  applyField,
  initialFormState,
  toDraftInput,
  viewOf,
  type FormState,
  type SetField,
} from "./builder-state";
import { BriefPanel, type BriefFields } from "./brief-panel";
import { SectionObjective } from "./section-objective";
import { SectionAdSets } from "./section-adsets";
import { SectionAudience, SectionPlacements } from "./section-audience";
import { SectionCreatives } from "./section-creatives";
import { SectionSummary } from "./section-summary";
import { ForecastCard } from "./forecast-card";
import { AdPreview } from "./ad-preview";
import { BuilderActions, type PendingAction } from "./builder-actions";
import { TemplateDialog } from "./template-dialog";

type Props = {
  clientId: string;
  slug: string;
  today: string;
  clientCurrency: string;
  adAccounts: BuilderAdAccount[];
  images: BuilderImage[];
  brand: BuilderBrand;
  noAccountGate: BuilderGate;
  history: HistoryRow[];
  namingPattern: string | null;
  websiteUrl: string | null;
  initial: DraftDTO | null;
  canManage: boolean;
  /** Server-computed: this user may approve the draft when it is READY. */
  canApprove: boolean;
  approval: { name: string | null; at: string } | null;
};

const snapshot = (s: FormState) => JSON.stringify(s);
const SIM_GATE: BuilderGate = { mode: "simulation", reasons: ["PLATFORM_NO_WRITER"] };

function downloadText(filename: string, content: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function CampaignBuilder(props: Props) {
  const {
    clientId,
    slug,
    today,
    clientCurrency,
    adAccounts,
    images,
    brand,
    noAccountGate,
    history,
    namingPattern,
    websiteUrl,
    initial,
    canManage,
  } = props;
  const router = useRouter();
  const listHref = `/clients/${slug}/ads/campaigns`;
  const [form, setForm] = React.useState<FormState>(() => {
    const meta = adAccounts.filter((a) => a.platform === "META");
    return initialFormState(initial, {
      today,
      defaultAdAccountId: meta.length === 1 ? meta[0]!.id : null,
      defaultBudget: clientCurrency === "IDR" ? 50_000 : 10,
    });
  });
  const [saved, setSaved] = React.useState(() => (initial ? snapshot(form) : ""));
  const [draftId, setDraftId] = React.useState(initial?.id ?? null);
  const [status, setStatus] = React.useState<DraftStatus>(initial?.status ?? "DRAFT");
  const [submitted, setSubmitted] = React.useState(
    initial?.status === "SUBMITTED"
      ? { externalId: initial.externalId, simulated: initial.simulated, submittedAt: initial.submittedAt }
      : null,
  );
  const [brief, setBrief] = React.useState<BriefFields>({ offer: "", audienceNotes: "", objective: null });
  const [attempted, setAttempted] = React.useState(false);
  const [pending, setPending] = React.useState<PendingAction>(null);
  const [aiPending, setAiPending] = React.useState<"full" | "fill" | null>(null);
  const [activeAdSet, setActiveAdSet] = React.useState(0);
  const [activeCreative, setActiveCreative] = React.useState(0);
  const [templateOpen, setTemplateOpen] = React.useState(false);

  const state = viewOf(form, activeAdSet);
  const set: SetField = React.useCallback(
    (key, value) => setForm((s) => applyField(s, activeAdSet, key, value)),
    [activeAdSet],
  );
  const platformAccounts = adAccounts.filter((a) => a.platform === form.platform);
  const account = platformAccounts.find((a) => a.id === form.adAccountId) ?? null;
  const currency = account?.currency ?? clientCurrency;
  const gate: BuilderGate = form.platform === "META" ? (account?.gate ?? noAccountGate) : SIM_GATE;
  const readOnly = !canManage || status === "SUBMITTED";
  const dirty = snapshot(form) !== saved;
  const draftInput = toDraftInput(form, currency);
  const checkOpts = { today, requireAdAccount: platformAccounts.length > 0 };
  const issues = allDraftIssues(draftInput, form.adSets, checkOpts);
  const checklist = preflightChecklist(
    { ...draftInput, platform: form.platform, adSets: form.adSets, namingPattern, websiteUrl },
    checkOpts,
  );
  const fieldIssues = (field: string) =>
    attempted ? Array.from(new Set(issues.filter((i) => i.field === field).map((i) => i.message))) : [];
  const days = scheduleDays(form.startDate, form.endDate || null);
  const forecast = forecastResults({
    history,
    platform: form.platform,
    objective: form.objective,
    dailyBudget: form.dailyBudget,
    days,
    currency,
    adSetBudgets: adSetDailyBudgets(form.dailyBudget, form.adSets),
  });

  const changePlatform = (p: AdPlatformKey) =>
    setForm((s) => {
      if (s.platform === p) return s;
      const accounts = adAccounts.filter((a) => a.platform === p);
      return {
        ...s,
        platform: p,
        adAccountId: accounts.length === 1 ? accounts[0]!.id : null,
        placements: p === "META" ? [...OBJECTIVE_DEFAULTS[s.objective].placements] : [],
      };
    });

  /** Persist the form; returns the draft id or null on failure (already toasted). */
  const persist = async (): Promise<{ id: string; created: boolean } | null> => {
    const next = form.name.trim()
      ? form
      : { ...form, name: `${objectiveLabel(form.objective)} · ${formatDate(form.startDate)}` };
    const res = await saveCampaignDraft({
      clientId,
      id: draftId ?? undefined,
      platform: next.platform,
      name: next.name,
      objective: next.objective,
      dailyBudget: next.dailyBudget,
      totalBudget: next.totalBudget,
      startDate: next.startDate,
      endDate: next.endDate || null,
      adAccountId: next.adAccountId,
      placements: next.placements,
      adSets: next.adSets,
      aiNotes: next.aiNotes,
    });
    if (!res.ok) {
      toast.error(res.error);
      return null;
    }
    if (next !== form) setForm(next);
    setSaved(snapshot(next));
    setDraftId(res.data.id);
    setStatus(res.data.status);
    return { id: res.data.id, created: res.data.created };
  };

  const afterWrite = (r: { id: string; created: boolean }) => {
    if (r.created) router.replace(`${listHref}/${r.id}`);
    else router.refresh();
  };

  const run = (action: Exclude<PendingAction, null>, fn: () => Promise<void>) => {
    setPending(action);
    fn().finally(() => setPending(null));
  };

  const onSave = () =>
    run("save", async () => {
      const r = await persist();
      if (!r) return;
      toast.success(r.created ? c.toast.created : c.toast.saved);
      afterWrite(r);
    });

  const onReady = () => {
    setAttempted(true);
    const blockers = preflightBlockers(checklist);
    if (issues.length || blockers.length) {
      toast.error(issues[0]?.message ?? blockers[0]?.detail ?? c.errors.preflight);
      const f = issues[0]?.field ?? "budget";
      const target = f.startsWith("creative-") ? f : `step-${sectionOf(f)}`;
      document.getElementById(target)?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    run("ready", async () => {
      const r = dirty || !draftId ? await persist() : { id: draftId, created: false };
      if (!r) return;
      const res = await markCampaignReady(r.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setStatus(res.data.status);
      toast.success(c.toast.ready);
      afterWrite(r);
    });
  };

  const onApprove = () =>
    run("approve", async () => {
      if (!draftId) return;
      if (dirty) {
        toast.error(c.errors.saveFirst);
        return;
      }
      const res = await approveCampaignDraft(draftId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      setStatus("APPROVED");
      toast.success(c.toast.approved);
      router.refresh();
    });

  const onSubmit = () =>
    run("submit", async () => {
      // An edit after approval needs a new approval: save first and stop if the status dropped.
      const r = dirty || !draftId ? await persist() : { id: draftId, created: false };
      if (!r) return;
      const res = await submitCampaignDraft(r.id);
      if (!res.ok) {
        toast.error(res.error);
        if (dirty) afterWrite(r);
        return;
      }
      setStatus("SUBMITTED");
      setSubmitted({
        externalId: res.data.externalId,
        simulated: res.data.simulated,
        submittedAt: new Date().toISOString(),
      });
      toast.success(res.data.simulated ? c.toast.submittedSim : c.toast.submitted);
      document.getElementById("step-summary")?.scrollIntoView({ behavior: "smooth", block: "start" });
      afterWrite(r);
    });

  const onDelete = () =>
    run("delete", async () => {
      if (!draftId) return;
      const res = await deleteCampaignDraft(draftId);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(c.toast.deleted);
      router.push(listHref);
    });

  const onExport = () =>
    run("export", async () => {
      const r = dirty || !draftId ? await persist() : { id: draftId, created: false };
      if (!r) return;
      const res = await exportCampaignCsvAction(r.id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      downloadText(res.data.filename, res.data.content);
      toast.success(c.toast.exported);
      if (r.created) afterWrite(r);
    });

  const onSaveTemplate = async (name: string) => {
    const res = await saveCampaignTemplate({
      clientId,
      name,
      draft: {
        platform: form.platform,
        objective: form.objective,
        dailyBudget: form.dailyBudget,
        startDate: form.startDate,
        endDate: form.endDate || null,
        placements: form.placements,
        adSets: form.adSets,
        aiNotes: form.aiNotes,
      },
    });
    if (!res.ok) {
      toast.error(res.error);
      return false;
    }
    toast.success(c.toast.templateSaved);
    return true;
  };

  const onFill = async () => {
    setAiPending("fill");
    try {
      const res = await suggestCampaignWithAi({
        clientId,
        objective: form.objective,
        brief: brief.offer.trim() || form.name,
        dailyBudget: form.dailyBudget,
        adAccountId: form.adAccountId,
        audience: state.audience,
        placements: form.placements,
        creatives: state.creatives,
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { audience, placements, creatives, aiNotes, mock } = res.data;
      setForm((s) => ({
        ...applyField(applyField(s, activeAdSet, "audience", audience), activeAdSet, "creatives", creatives),
        placements: s.platform === "META" ? placements : [],
        aiNotes: aiNotes || s.aiNotes,
      }));
      toast.success(mock ? c.toast.aiFilledMock : c.toast.aiFilled);
    } finally {
      setAiPending(null);
    }
  };

  const onFull = async () => {
    if (!brief.offer.trim() || !form.totalBudget || form.totalBudget <= 0 || !form.startDate) {
      toast.error(c.errors.briefInvalid);
      document.getElementById("step-brief")?.scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    setAiPending("full");
    try {
      const res = await suggestFullCampaignWithAi({
        clientId,
        adAccountId: form.adAccountId,
        brief: {
          offer: brief.offer,
          audienceNotes: brief.audienceNotes,
          totalBudget: form.totalBudget,
          startDate: form.startDate,
          endDate: form.endDate,
          platform: form.platform,
          objective: brief.objective,
        },
        current: { name: form.name, placements: form.placements, adSets: form.adSets, aiNotes: form.aiNotes },
      });
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      const { mock, ...r } = res.data;
      setForm((s) => ({
        ...s,
        name: r.name,
        objective: r.objective,
        dailyBudget: r.dailyBudget,
        totalBudget: r.totalBudget,
        startDate: r.startDate,
        endDate: r.endDate,
        placements: r.placements,
        adSets: r.adSets,
        aiNotes: r.aiNotes,
      }));
      setActiveAdSet(0);
      toast.success(mock ? c.toast.aiFullMock : c.toast.aiFull);
    } finally {
      setAiPending(null);
    }
  };

  const sectionProps = { state, set, disabled: readOnly, issues: fieldIssues };
  const preview = (
    <AdPreview
      brand={brand}
      creatives={state.creatives}
      active={activeCreative}
      onActive={setActiveCreative}
    />
  );
  const canAi = !readOnly;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[minmax(0,1fr)_380px]">
      <div className="min-w-0 space-y-5">
        {!canManage ? (
          <Note>{c.viewerReadOnly}</Note>
        ) : status === "SUBMITTED" ? (
          <Note>{c.submittedReadOnly}</Note>
        ) : null}
        {status === "READY" && !props.canApprove && canManage ? <Note>{c.waitingApproval}</Note> : null}
        {canAi ? (
          <BriefPanel
            brief={brief}
            onBrief={setBrief}
            platform={form.platform}
            onPlatform={changePlatform}
            totalBudget={form.totalBudget}
            onTotalBudget={(v) => setForm((s) => ({ ...s, totalBudget: v }))}
            startDate={form.startDate}
            endDate={form.endDate}
            onDates={(start, end) => setForm((s) => ({ ...s, startDate: start, endDate: end }))}
            today={today}
            currency={currency}
            disabled={readOnly}
            canAi={canAi}
            pending={aiPending}
            onFull={onFull}
            onFill={onFill}
          />
        ) : null}
        <SectionObjective
          {...sectionProps}
          adAccounts={platformAccounts}
          currency={currency}
          today={today}
          showDates={!canAi}
        />
        <SectionAdSets
          adSets={form.adSets}
          onChange={(adSets) => setForm((s) => ({ ...s, adSets }))}
          active={activeAdSet}
          onActive={setActiveAdSet}
          dailyBudget={form.dailyBudget}
          currency={currency}
          platform={form.platform}
          disabled={readOnly}
          issues={fieldIssues}
        />
        <SectionAudience {...sectionProps} />
        <SectionPlacements {...sectionProps} />
        <SectionCreatives
          {...sectionProps}
          images={images}
          active={activeCreative}
          onActive={setActiveCreative}
          websiteUrl={websiteUrl}
        />
        <div className="lg:hidden">{preview}</div>
        {!submitted ? <ForecastCard forecast={forecast} currency={currency} openEnded={!days} /> : null}
        <SectionSummary
          state={state}
          set={set}
          currency={currency}
          gate={gate}
          issues={issues}
          checklist={checklist}
          approval={props.approval}
          disabled={readOnly}
          submitted={submitted}
        />
        {canManage ? (
          <BuilderActions
            status={status}
            canDelete={Boolean(draftId)}
            simulated={gate.mode === "simulation"}
            platformName={c.platforms[form.platform] ?? form.platform}
            pending={pending}
            canApprove={props.canApprove}
            canExport
            onSave={onSave}
            onReady={onReady}
            onApprove={onApprove}
            onSubmit={onSubmit}
            onDelete={onDelete}
            onTemplate={() => setTemplateOpen(true)}
            onExport={onExport}
          />
        ) : null}
        <TemplateDialog
          open={templateOpen}
          onOpenChange={setTemplateOpen}
          defaultName={form.name}
          onSave={onSaveTemplate}
        />
      </div>
      <aside className="hidden min-w-0 lg:sticky lg:top-6 lg:block lg:self-start">{preview}</aside>
    </div>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-2xl border border-dashed px-4 py-2.5 text-sm text-muted-foreground">{children}</p>
  );
}

function sectionOf(field: string): string {
  if (field === "audience") return "audience";
  if (field === "placements") return "placements";
  if (field === "creatives") return "creatives";
  if (field.startsWith("adset-")) return "adsets";
  return "objective";
}
