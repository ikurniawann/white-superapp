"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Loader2, PenLine, Sparkles } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { MarkdownLite } from "@/features/reports/components/ai-insight-card";
import { updateContentReportSummary } from "@/features/content/actions";
import { c } from "@/features/content/strings";
import { t } from "@/i18n/id";

const prose =
  "prose prose-sm max-w-none text-sm text-foreground/90 dark:prose-invert [&_h2]:mt-3 [&_h2]:text-sm [&_h2]:font-semibold [&_ol]:pl-4 [&_ul]:pl-4";

/** Report summary with an inline markdown editor for writers. */
export function ReportSummary({
  slug,
  reportId,
  summary,
  aiModel,
  summaryEdited,
  canWrite,
}: {
  slug: string;
  reportId: string;
  summary: string;
  aiModel: string;
  summaryEdited: boolean;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = React.useState(false);
  const [tab, setTab] = React.useState<"write" | "preview">("write");
  const [draft, setDraft] = React.useState(summary);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, start] = React.useTransition();

  const open = () => {
    setDraft(summary);
    setTab("write");
    setError(null);
    setEditing(true);
  };
  const save = () => {
    if (!draft.trim()) {
      setError(c.summaryEmpty);
      return;
    }
    start(async () => {
      const res = await updateContentReportSummary({ slug, reportId, summary: draft });
      if (!res.ok) {
        setError(res.fieldErrors?.summary?.[0] ?? res.error);
        return;
      }
      toast.success(c.summarySaved);
      setEditing(false);
      router.refresh();
    });
  };

  if (editing) {
    return (
      <div className="flex flex-col gap-3">
        <Tabs value={tab} onValueChange={(v) => setTab(v as "write" | "preview")}>
          <TabsList>
            <TabsTrigger value="write">{c.summaryWrite}</TabsTrigger>
            <TabsTrigger value="preview">{c.summaryPreview}</TabsTrigger>
          </TabsList>
        </Tabs>
        {tab === "write" ? (
          <Textarea
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              if (error) setError(null);
            }}
            placeholder={c.summaryPlaceholder}
            aria-label={c.editSummary}
            aria-invalid={error ? true : undefined}
            maxLength={20000}
            rows={14}
            className="min-h-64 font-mono text-[13px]"
            autoFocus
          />
        ) : (
          <div className="min-h-64 rounded-2xl border border-input px-3.5 py-2.5">
            {draft.trim() ? (
              <div className={prose}>
                <MarkdownLite text={draft} />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{c.none}</p>
            )}
          </div>
        )}
        {error ? (
          <p className="text-sm text-destructive">{error}</p>
        ) : (
          <p className="text-xs text-muted-foreground">{c.summaryHint}</p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" disabled={pending} onClick={() => setEditing(false)}>
            {t.common.cancel}
          </Button>
          <Button disabled={pending} onClick={save}>
            {pending ? <Loader2 className="animate-spin" /> : null} {c.saveSummary}
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div>
      {summary ? (
        <div className={prose}>
          <MarkdownLite text={summary} />
        </div>
      ) : (
        <p className="text-sm text-muted-foreground">{c.none}</p>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1 text-xs text-muted-foreground">
          {summaryEdited ? (
            <>
              <PenLine className="size-3" /> {c.summaryEditedNote}
            </>
          ) : aiModel ? (
            <>
              <Sparkles className="size-3" /> {aiModel === "mock" ? c.summaryMock : c.summaryModel(aiModel)}
            </>
          ) : null}
        </p>
        {canWrite ? (
          <Button variant="outline" size="sm" onClick={open}>
            <PenLine /> {c.editSummary}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
