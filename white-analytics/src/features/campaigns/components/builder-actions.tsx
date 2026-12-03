"use client";

import {
  BadgeCheck,
  CheckCheck,
  Download,
  FileStack,
  Loader2,
  MoreHorizontal,
  Save,
  SendHorizonal,
  Trash2,
} from "lucide-react";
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
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { DraftStatus } from "@/features/campaigns/lib";
import { c } from "@/features/campaigns/strings";

export type PendingAction = "save" | "ready" | "approve" | "submit" | "delete" | "export" | null;

/**
 * Sticky action bar. On phones it replaces the app tab bar (this route is listed
 * in the shell HAS_OWN_BOTTOM_BAR list); from lg it sits in flow.
 * Lifecycle: DRAFT → (Ajukan persetujuan) READY → (Setujui, by another manager or an admin) APPROVED → (Kirim) SUBMITTED.
 */
export function BuilderActions({
  status,
  canDelete,
  simulated,
  platformName,
  pending,
  canApprove,
  canExport,
  onSave,
  onReady,
  onApprove,
  onSubmit,
  onDelete,
  onTemplate,
  onExport,
}: {
  status: DraftStatus;
  canDelete: boolean;
  simulated: boolean;
  platformName: string;
  pending: PendingAction;
  canApprove: boolean;
  canExport: boolean;
  onSave: () => void;
  onReady: () => void;
  onApprove: () => void;
  onSubmit: () => void;
  onDelete: () => void;
  onTemplate: () => void;
  onExport: () => void;
}) {
  const busy = pending !== null;
  const spin = (a: PendingAction) => (pending === a ? <Loader2 className="animate-spin" /> : null);
  return (
    <div className="sticky bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-10 flex flex-wrap items-center gap-2 rounded-[1.5rem] bg-card p-2.5 shadow-(--card-shadow) lg:static lg:p-3">
      {canDelete ? (
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="ghost" size="icon-sm" aria-label={c.delete} disabled={busy}>
              {spin("delete") ?? <Trash2 />}
            </Button>
          </AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>{c.deleteConfirmTitle}</AlertDialogTitle>
              <AlertDialogDescription>{c.deleteConfirmDesc}</AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>{c.cancel}</AlertDialogCancel>
              <AlertDialogAction variant="destructive" onClick={onDelete}>
                {c.confirmDelete}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      ) : null}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button type="button" variant="ghost" size="icon-sm" aria-label={c.saveAsTemplate} disabled={busy}>
            {spin("export") ?? <MoreHorizontal />}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start">
          <DropdownMenuItem onSelect={onTemplate}>
            <FileStack /> {c.saveAsTemplate}
          </DropdownMenuItem>
          {canExport ? (
            <DropdownMenuItem onSelect={onExport}>
              <Download /> {c.exportCsv}
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
      {status !== "SUBMITTED" ? (
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" onClick={onSave} disabled={busy}>
            {spin("save") ?? <Save />}
            {pending === "save" ? c.saving : c.save}
          </Button>
          {status === "DRAFT" ? (
            <Button type="button" size="sm" onClick={onReady} disabled={busy}>
              {spin("ready") ?? <CheckCheck />}
              {c.markReady}
            </Button>
          ) : status === "READY" ? (
            canApprove ? (
              <AlertDialog>
                <AlertDialogTrigger asChild>
                  <Button type="button" size="sm" disabled={busy}>
                    {spin("approve") ?? <BadgeCheck />}
                    {pending === "approve" ? c.approving : c.approve}
                  </Button>
                </AlertDialogTrigger>
                <AlertDialogContent>
                  <AlertDialogHeader>
                    <AlertDialogTitle>{c.approveConfirmTitle}</AlertDialogTitle>
                    <AlertDialogDescription>{c.approveConfirmDesc}</AlertDialogDescription>
                  </AlertDialogHeader>
                  <AlertDialogFooter>
                    <AlertDialogCancel>{c.cancel}</AlertDialogCancel>
                    <AlertDialogAction onClick={onApprove}>{c.approve}</AlertDialogAction>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            ) : (
              <span className="max-w-56 text-xs text-muted-foreground">{c.selfApproveBlocked}</span>
            )
          ) : (
            <AlertDialog>
              <AlertDialogTrigger asChild>
                <Button type="button" size="sm" disabled={busy}>
                  {spin("submit") ?? <SendHorizonal />}
                  {pending === "submit"
                    ? c.submitting
                    : simulated
                      ? c.submitSimulated
                      : c.submitPlatform(platformName)}
                </Button>
              </AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{c.submitConfirmTitle}</AlertDialogTitle>
                  <AlertDialogDescription>
                    {simulated ? c.submitConfirmSim : c.submitConfirmReal}
                  </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{c.cancel}</AlertDialogCancel>
                  <AlertDialogAction onClick={onSubmit}>{c.confirm}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          )}
        </div>
      ) : null}
    </div>
  );
}
