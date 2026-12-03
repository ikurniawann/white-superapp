"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { ClipboardCheck, Sparkles } from "lucide-react";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { reviewAuditWithAi, runAdAuditNow } from "@/features/ads-automation/actions";
import { aa } from "@/features/ads-automation/strings";

/** "Audit sekarang". */
export function RunAuditButton({ slug }: { slug: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await runAdAuditNow(slug);
      if (res.ok) {
        toast.success(aa.audit.ran(res.data.findings, res.data.score ?? 0));
        router.refresh();
      } else toast.error(res.error);
    });
  return (
    <Button size="sm" onClick={run} disabled={pending}>
      <ClipboardCheck className={pending ? "size-4 animate-pulse" : "size-4"} />
      {pending ? aa.audit.running : aa.audit.runNow}
    </Button>
  );
}

/** "Review dengan AI" for one audit. */
export function AiReviewButton({ slug, auditId, hasSummary }: { slug: string; auditId: string; hasSummary: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const run = () =>
    start(async () => {
      const res = await reviewAuditWithAi(slug, auditId);
      if (res.ok) {
        toast.success(aa.audit.aiDone);
        router.refresh();
      } else toast.error(res.error);
    });
  return (
    <Button variant={hasSummary ? "ghost" : "outline"} size="sm" onClick={run} disabled={pending}>
      <Sparkles className={pending ? "size-4 animate-pulse" : "size-4"} />
      {pending ? aa.audit.aiRunning : hasSummary ? aa.audit.aiRerun : aa.audit.aiRun}
    </Button>
  );
}
