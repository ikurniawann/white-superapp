"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Card, CardContent } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { InfoHint } from "@/components/dashboard/info-hint";
import { cn } from "@/lib/utils";
import { updateAutoInsightCadence } from "@/features/ads-automation/auto-insight-actions";
import {
  INSIGHT_CADENCES,
  nextRunDay,
  type InsightCadence,
} from "@/features/ads-automation/auto-insight-schedule";
import { ai } from "@/features/ads-automation/auto-insight-strings";

/**
 * Mati / Mingguan / Bulanan for `Client.autoInsight`. `variant="card"` is the
 * settings block; `variant="inline"` is the compact control in the overview
 * panel. Members without manage rights see the current cadence only.
 */
export function AutoInsightCadenceForm({
  slug,
  cadence,
  canManage,
  variant = "card",
  className,
}: {
  slug: string;
  cadence: InsightCadence;
  canManage: boolean;
  variant?: "card" | "inline";
  className?: string;
}) {
  const router = useRouter();
  const [value, setValue] = useState<InsightCadence>(cadence);
  const [pending, start] = useTransition();
  const summary = ai.cadence.summary(value, nextRunDay(value, new Date()));

  const save = (next: InsightCadence) => {
    const prev = value;
    setValue(next);
    start(async () => {
      const res = await updateAutoInsightCadence(slug, next);
      if (res.ok) {
        toast.success(ai.cadence.saved);
        router.refresh();
      } else {
        setValue(prev);
        toast.error(res.error);
      }
    });
  };

  const control = canManage ? (
    <ToggleGroup
      type="single"
      size="sm"
      variant="outline"
      value={value}
      disabled={pending}
      onValueChange={(v) => v && v !== value && save(v as InsightCadence)}
      aria-label={ai.cadence.label}
    >
      {INSIGHT_CADENCES.map((c) => (
        <ToggleGroupItem key={c} value={c}>
          {ai.cadence.options[c]}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  ) : null;

  const status = (
    <p className="text-xs text-muted-foreground" suppressHydrationWarning>
      {summary}
    </p>
  );

  if (variant === "inline") {
    return (
      <div className={cn("flex flex-wrap items-center gap-x-3 gap-y-2", className)}>
        {control}
        {status}
      </div>
    );
  }

  return (
    <Card className={className}>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-1.5">
          <Label>{ai.cadence.label}</Label>
          <InfoHint>{ai.cadence.hint}</InfoHint>
        </div>
        {control}
        {status}
      </CardContent>
    </Card>
  );
}
