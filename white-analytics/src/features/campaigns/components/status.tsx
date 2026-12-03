import { StatusBadge, type StatusKind } from "@/components/dashboard/status-badge";
import { c } from "@/features/campaigns/strings";

const KIND: Record<string, StatusKind> = { DRAFT: "neutral", READY: "warning", APPROVED: "info", SUBMITTED: "good" };

/** Draft lifecycle badge (icon + label, status colours only for real status). */
export function DraftStatusBadge({ status }: { status: string }) {
  return <StatusBadge kind={KIND[status] ?? "neutral"}>{c.status[status] ?? status}</StatusBadge>;
}

/** Shown on every simulated submission: nothing was created on the platform. */
export function SimulatedBadge({ short = false, platform = "META" }: { short?: boolean; platform?: string }) {
  return (
    <StatusBadge kind="warning" className="max-w-full whitespace-normal text-left">
      {short ? c.simulatedShort : platform === "META" ? c.simulatedBadge : c.simulatedPlatform}
    </StatusBadge>
  );
}
