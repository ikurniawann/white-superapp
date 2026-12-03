"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { FilePlus2, Loader2, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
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
import { toast } from "@/lib/toast";
import { formatRelative } from "@/lib/format";
import { createDraftFromTemplate, deleteCampaignTemplate } from "@/features/campaigns/actions-templates";
import type { TemplateRow } from "@/features/campaigns/queries";
import { c, objectiveLabel } from "@/features/campaigns/strings";
import { Block } from "./block";

/** Saved templates: start a new draft from one, or delete it. */
export function TemplateList({
  slug,
  templates,
  canManage,
}: {
  slug: string;
  templates: TemplateRow[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = React.useState<string | null>(null);

  const use = async (id: string) => {
    setBusy(id);
    try {
      const res = await createDraftFromTemplate(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(c.toast.fromTemplate);
      router.push(`/clients/${slug}/ads/campaigns/${res.data.id}`);
    } finally {
      setBusy(null);
    }
  };

  const remove = async (id: string) => {
    setBusy(id);
    try {
      const res = await deleteCampaignTemplate(id);
      if (!res.ok) {
        toast.error(res.error);
        return;
      }
      toast.success(c.toast.templateDeleted);
      router.refresh();
    } finally {
      setBusy(null);
    }
  };

  return (
    <Block title={c.templatesTitle}>
      {templates.length ? (
        <ul className="divide-y divide-border/60">
          {templates.map((t) => (
            <li key={t.id} className="flex flex-wrap items-center gap-3 py-3">
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-medium">{t.name}</div>
                <div className="truncate text-xs text-muted-foreground">
                  {c.templateMeta(
                    c.platforms[t.platform] ?? t.platform,
                    objectiveLabel(t.objective),
                    t.adSets,
                  )}{" "}
                  · {c.updated(formatRelative(t.updatedAt))}
                </div>
              </div>
              {canManage ? (
                <div className="flex items-center gap-1">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => use(t.id)}
                    disabled={busy !== null}
                  >
                    {busy === t.id ? <Loader2 className="animate-spin" /> : <FilePlus2 />}
                    {c.templateUse}
                  </Button>
                  <AlertDialog>
                    <AlertDialogTrigger asChild>
                      <Button
                        type="button"
                        size="icon-sm"
                        variant="ghost"
                        aria-label={c.templateDelete(t.name)}
                        disabled={busy !== null}
                      >
                        <Trash2 />
                      </Button>
                    </AlertDialogTrigger>
                    <AlertDialogContent>
                      <AlertDialogHeader>
                        <AlertDialogTitle>{c.templateDeleteTitle}</AlertDialogTitle>
                        <AlertDialogDescription>{c.templateDeleteDesc}</AlertDialogDescription>
                      </AlertDialogHeader>
                      <AlertDialogFooter>
                        <AlertDialogCancel>{c.cancel}</AlertDialogCancel>
                        <AlertDialogAction variant="destructive" onClick={() => remove(t.id)}>
                          {c.confirmDelete}
                        </AlertDialogAction>
                      </AlertDialogFooter>
                    </AlertDialogContent>
                  </AlertDialog>
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-muted-foreground">{c.templatesEmpty}</p>
      )}
    </Block>
  );
}
