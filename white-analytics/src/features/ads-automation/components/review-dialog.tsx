"use client";

import { useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ActionResult } from "@/lib/action-result";
import type { Pic } from "@/features/ads-automation/queries";
import { aa } from "@/features/ads-automation/strings";

const NO_PIC = "__none";

export type ReviewValues = { status: string; assigneeId: string | null; note: string };

/**
 * Shared review dialog for alerts and audit findings: pick a status, a PIC and a
 * note. Statuses listed in `reasonFor` need a note (shown as "Alasan").
 */
export function ReviewDialog({
  title,
  subject,
  statuses,
  reasonFor = [],
  pics,
  initial,
  submit,
  successMessage,
  trigger,
}: {
  title: string;
  subject: ReactNode;
  statuses: { value: string; label: string }[];
  reasonFor?: string[];
  pics: Pic[];
  initial: ReviewValues;
  submit: (values: ReviewValues) => Promise<ActionResult<unknown>>;
  successMessage: string;
  trigger: ReactNode;
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [status, setStatus] = useState(initial.status);
  const [assigneeId, setAssigneeId] = useState<string | null>(initial.assigneeId);
  const [note, setNote] = useState(initial.note);
  const needsReason = reasonFor.includes(status);
  const missingReason = needsReason && !note.trim();

  const onOpenChange = (v: boolean) => {
    if (v) {
      setStatus(initial.status);
      setAssigneeId(initial.assigneeId);
      setNote(initial.note);
    }
    setOpen(v);
  };

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (missingReason) {
      toast.error(aa.review.reasonRequired);
      return;
    }
    start(async () => {
      const res = await submit({ status, assigneeId, note });
      if (res.ok) {
        toast.success(successMessage);
        setOpen(false);
        router.refresh();
      } else toast.error(res.error);
    });
  };

  // a PIC that left the client still shows as the current value
  const picOptions = assigneeId && !pics.some((p) => p.id === assigneeId) ? [...pics, { id: assigneeId, name: aa.review.unknownUser }] : pics;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form onSubmit={onSubmit} className="space-y-5">
          <DialogHeader>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="line-clamp-3">{subject}</DialogDescription>
          </DialogHeader>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{aa.review.status}</legend>
            <div className="flex flex-wrap gap-2" role="radiogroup">
              {statuses.map((s) => (
                <Button
                  key={s.value}
                  type="button"
                  size="sm"
                  variant={status === s.value ? "default" : "outline"}
                  role="radio"
                  aria-checked={status === s.value}
                  onClick={() => setStatus(s.value)}
                >
                  {s.label}
                </Button>
              ))}
            </div>
          </fieldset>
          <div className="space-y-2">
            <Label>{aa.review.pic}</Label>
            <Select value={assigneeId ?? NO_PIC} onValueChange={(v) => setAssigneeId(v === NO_PIC ? null : v)}>
              <SelectTrigger size="sm" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_PIC}>{aa.review.noPic}</SelectItem>
                {picOptions.map((p) => (
                  <SelectItem key={p.id} value={p.id}>
                    {p.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="review-note">{needsReason ? aa.review.reasonLabel : aa.review.note}</Label>
            <Textarea
              id="review-note"
              value={note}
              maxLength={1000}
              rows={3}
              placeholder={needsReason ? aa.review.reasonPlaceholder : aa.review.notePlaceholder}
              aria-invalid={missingReason || undefined}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>
              {aa.review.cancel}
            </Button>
            <Button type="submit" size="sm" disabled={pending || missingReason}>
              {aa.review.save}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
