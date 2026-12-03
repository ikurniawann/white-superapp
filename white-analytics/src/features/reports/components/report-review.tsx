"use client";

import * as React from "react";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Download, Loader2, Plus, RefreshCw, Save, Sparkles, X } from "lucide-react";
import { toast } from "@/lib/toast";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { InfoHint } from "@/components/dashboard/info-hint";
import { finalizeReport, refreshReportSnapshot, regenerateReportInsight, updateReportSections } from "@/features/reports/actions";
import { ReportSnapshotPreview } from "@/features/reports/components/report-snapshot-preview";
import { applyReportEdits } from "@/features/reports/pdf/compose";
import type { ReportPdfData } from "@/features/reports/pdf/types";
import {
  INTRO_KEY,
  MAX_ACTION_ITEMS,
  type ReportModuleKey,
  type ReportSectionsEdit,
  type SummaryBlock,
} from "@/features/reports/sections-edit";
import { rs } from "@/features/reports/strings";
import { t } from "@/i18n/id";
import type { ActionResult } from "@/lib/action-result";

type Draft = {
  title: string;
  blocks: SummaryBlock[];
  notes: Partial<Record<ReportModuleKey, string>>;
  hiddenModules: ReportModuleKey[];
};

function ConfirmButton({
  label,
  icon,
  title,
  description,
  confirmLabel,
  onConfirm,
  pending,
  skipConfirm = false,
  variant = "outline",
}: {
  label: string;
  icon: React.ReactNode;
  title: string;
  description: string;
  confirmLabel?: string;
  onConfirm: () => void;
  pending: boolean;
  skipConfirm?: boolean;
  variant?: "outline" | "default";
}) {
  const button = (
    <Button variant={variant} size="sm" disabled={pending} onClick={skipConfirm ? onConfirm : undefined}>
      {pending ? <Loader2 className="size-3.5 animate-spin" /> : icon}
      {label}
    </Button>
  );
  if (skipConfirm) return button;
  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>{button}</AlertDialogTrigger>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{t.common.cancel}</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>{confirmLabel ?? label}</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

function BlockEditor({ block, onChange }: { block: SummaryBlock; onChange: (next: SummaryBlock) => void }) {
  const isIntro = block.key === INTRO_KEY;
  const items = block.items;
  const setItem = (i: number, value: string) => onChange({ ...block, items: items!.map((s, j) => (j === i ? value : s)) });
  return (
    <div className="space-y-3 rounded-2xl bg-muted/35 p-4">
      <div className="flex items-end gap-3">
        <div className="min-w-0 flex-1 space-y-1.5">
          <Label htmlFor={`block-title-${block.key}`} className="text-xs text-muted-foreground">
            {isIntro ? rs.review.introTitle : rs.review.sectionTitle}
          </Label>
          {isIntro ? null : (
            <Input id={`block-title-${block.key}`} value={block.title} maxLength={120} onChange={(e) => onChange({ ...block, title: e.target.value })} />
          )}
        </div>
        <label className="flex shrink-0 cursor-pointer items-center gap-2 pb-2 text-xs text-muted-foreground">
          <Switch checked={block.hidden} onCheckedChange={(hidden) => onChange({ ...block, hidden })} aria-label={rs.review.hideSection} />
          {rs.review.hideSection}
        </label>
      </div>
      {block.hidden ? (
        <p className="text-xs text-muted-foreground">{rs.review.hidden}</p>
      ) : items !== undefined ? (
        <div className="space-y-2">
          {items.map((item, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="pt-2 text-xs font-semibold tabular text-muted-foreground">{i + 1}.</span>
              <Textarea
                aria-label={rs.review.actionItem(i + 1)}
                value={item}
                rows={2}
                maxLength={600}
                className="min-h-0 flex-1"
                onChange={(e) => setItem(i, e.target.value)}
              />
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={rs.review.removeItem}
                onClick={() => onChange({ ...block, items: items.filter((_, j) => j !== i) })}
              >
                <X />
              </Button>
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <Button
              type="button"
              variant="outline"
              size="xs"
              disabled={items.length >= MAX_ACTION_ITEMS}
              onClick={() => onChange({ ...block, items: [...items, ""] })}
            >
              <Plus /> {rs.review.addItem}
            </Button>
            {items.filter((s) => s.trim()).length !== 5 ? <span className="text-xs text-warning">{rs.review.actionPlanHint}</span> : null}
          </div>
        </div>
      ) : (
        <div className="space-y-1.5">
          <Label htmlFor={`block-body-${block.key}`} className="text-xs text-muted-foreground">
            {rs.review.sectionBody}
          </Label>
          <Textarea
            id={`block-body-${block.key}`}
            value={block.body}
            rows={block.key === "summary" || isIntro ? 5 : 6}
            onChange={(e) => onChange({ ...block, body: e.target.value })}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Review screen of a DRAFT report: toolbar, text editor and a live preview that
 * renders the same data as the PDF. Remounted (via `key`) after each save so the
 * local draft always starts from what is stored.
 */
export function ReportReview({
  slug,
  reportId,
  base,
  status,
  canEdit,
  aiSummary,
  initial,
  textEdited,
}: {
  slug: string;
  reportId: string;
  /** Snapshot numbers without edits. */
  base: ReportPdfData;
  status: "DRAFT" | "FINAL";
  canEdit: boolean;
  aiSummary: string | null;
  initial: Draft;
  textEdited: boolean;
}) {
  const router = useRouter();
  const [draft, setDraft] = React.useState<Draft>(initial);
  const [pendingAction, setPendingAction] = React.useState<string | null>(null);
  const [, startTransition] = useTransition();
  const dirty = JSON.stringify(draft) !== JSON.stringify(initial);
  const editable = canEdit && status === "DRAFT";

  // Untouched AI text renders exactly like the PDF does (raw AI markdown).
  const blocksChanged = textEdited || JSON.stringify(draft.blocks) !== JSON.stringify(initial.blocks);
  const sections: ReportSectionsEdit = { version: 1, blocks: blocksChanged ? draft.blocks : null, notes: draft.notes, hiddenModules: draft.hiddenModules };
  const preview = applyReportEdits(base, { title: draft.title || initial.title, aiSummary, status }, sections);

  const run = (name: string, fn: () => Promise<ActionResult<{ id: string }>>, success: string) => {
    setPendingAction(name);
    startTransition(async () => {
      const res = await fn();
      setPendingAction(null);
      if (res.ok) {
        toast.success(success);
        router.refresh();
      } else {
        toast.error(res.error);
      }
    });
  };

  const save = () =>
    run("save", () => updateReportSections(slug, reportId, { title: draft.title, blocks: draft.blocks, notes: draft.notes, hiddenModules: draft.hiddenModules }), rs.review.saved);
  const refresh = () => run("refresh", () => refreshReportSnapshot(slug, reportId), rs.review.refreshed);
  const regenerate = () => run("regenerate", () => regenerateReportInsight(slug, reportId), rs.review.regenerated);
  const finalize = () => {
    if (dirty) {
      toast.error(rs.review.finalizeUnsaved);
      return;
    }
    run("finalize", () => finalizeReport(slug, reportId), rs.review.finalized);
  };

  const setBlock = (i: number, next: SummaryBlock) => setDraft((d) => ({ ...d, blocks: d.blocks.map((b, j) => (j === i ? next : b)) }));
  const setNote = (key: ReportModuleKey, value: string) => setDraft((d) => ({ ...d, notes: { ...d.notes, [key]: value } }));
  const setHidden = (key: ReportModuleKey, hidden: boolean) =>
    setDraft((d) => ({ ...d, hiddenModules: hidden ? [...d.hiddenModules.filter((m) => m !== key), key] : d.hiddenModules.filter((m) => m !== key) }));

  const busy = pendingAction != null;
  const hasAi = draft.blocks.length > 0 || Boolean(aiSummary);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild variant={status === "FINAL" ? "default" : "outline"} size="sm">
          <a href={`/api/reports/${reportId}/pdf`}>
            <Download className="size-3.5" /> {status === "FINAL" ? rs.review.downloadFinal : rs.review.downloadDraft}
          </a>
        </Button>
        {editable ? (
          <>
            <ConfirmButton
              label={pendingAction === "refresh" ? rs.review.refreshing : rs.review.refresh}
              icon={<RefreshCw className="size-3.5" />}
              title={rs.review.refreshTitle}
              description={rs.review.refreshDesc}
              confirmLabel={rs.review.refresh}
              onConfirm={refresh}
              pending={busy}
            />
            <ConfirmButton
              label={pendingAction === "regenerate" ? rs.review.regenerating : hasAi ? rs.review.regenerate : rs.review.generateAi}
              icon={<Sparkles className="size-3.5" />}
              title={rs.review.regenerateTitle}
              description={rs.review.regenerateDesc}
              confirmLabel={rs.review.regenerateConfirm}
              onConfirm={regenerate}
              pending={busy}
              skipConfirm={!textEdited && !dirty}
            />
            <ConfirmButton
              label={pendingAction === "finalize" ? rs.review.finalizing : rs.review.finalize}
              icon={<CheckCircle2 className="size-3.5" />}
              title={rs.review.finalizeTitle}
              description={rs.review.finalizeDesc}
              onConfirm={finalize}
              pending={busy}
              variant="default"
            />
          </>
        ) : null}
      </div>

      <div className={editable ? "grid items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]" : undefined}>
        {editable ? (
          <Card className="gap-5 lg:sticky lg:top-4">
            <CardHeader>
              <CardTitle className="flex items-center gap-1.5 text-base">
                {rs.review.editorTitle} <InfoHint>{rs.review.editorHint}</InfoHint>
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-6">
              <div className="space-y-1.5">
                <Label htmlFor="review-title">{rs.review.reportTitle}</Label>
                <Input id="review-title" value={draft.title} maxLength={160} onChange={(e) => setDraft((d) => ({ ...d, title: e.target.value }))} />
              </div>

              <section className="space-y-3">
                <h3 className="text-sm font-semibold">{rs.review.analysis}</h3>
                {draft.blocks.length === 0 ? <p className="text-sm text-muted-foreground">{rs.review.noAnalysis}</p> : null}
                {draft.blocks.map((b, i) => (
                  <BlockEditor key={b.key} block={b} onChange={(next) => setBlock(i, next)} />
                ))}
              </section>

              {base.modules.length > 0 ? (
                <section className="space-y-3">
                  <h3 className="text-sm font-semibold">{rs.review.modules}</h3>
                  {base.modules.map((m) => {
                    const hidden = draft.hiddenModules.includes(m.key);
                    return (
                      <div key={m.key} className="space-y-2 rounded-2xl bg-muted/35 p-4">
                        <div className="flex items-center justify-between gap-3">
                          <Label htmlFor={`note-${m.key}`} className="text-sm font-medium">
                            {m.title}
                          </Label>
                          <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                            <Switch checked={hidden} onCheckedChange={(v) => setHidden(m.key, v)} aria-label={rs.review.hideModule} />
                            {rs.review.hideModule}
                          </label>
                        </div>
                        {hidden ? null : (
                          <Textarea
                            id={`note-${m.key}`}
                            value={draft.notes[m.key] ?? ""}
                            rows={3}
                            maxLength={2000}
                            placeholder={rs.review.notePlaceholder}
                            onChange={(e) => setNote(m.key, e.target.value)}
                          />
                        )}
                      </div>
                    );
                  })}
                </section>
              ) : null}

              <div className="flex flex-wrap items-center justify-end gap-3 border-t pt-4">
                {dirty ? <span className="text-xs text-warning">{rs.review.unsaved}</span> : null}
                <Button onClick={save} disabled={!dirty || busy || !draft.title.trim()}>
                  {pendingAction === "save" ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
                  {pendingAction === "save" ? rs.review.saving : rs.review.save}
                </Button>
              </div>
            </CardContent>
          </Card>
        ) : null}

        <section className="min-w-0 space-y-3">
          <h3 className="flex items-center gap-1.5 text-sm font-semibold">
            {rs.review.previewTitle} <InfoHint>{rs.review.previewHint}</InfoHint>
          </h3>
          <ReportSnapshotPreview data={preview} />
        </section>
      </div>
    </div>
  );
}
