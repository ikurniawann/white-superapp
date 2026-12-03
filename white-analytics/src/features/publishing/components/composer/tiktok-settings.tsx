"use client";

import * as React from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { InfoHint } from "@/components/dashboard/info-hint";
import { PlatformIcon } from "@/features/social/components/platform-icon";
import { getTikTokCreatorOptions, type TikTokCreatorResult } from "@/features/publishing/actions-tiktok";
import { privacyLabel, type TikTokPostSettings } from "@/features/publishing/tiktok-options";
import { p } from "@/features/publishing/strings";

type Load = { key: string; result: TikTokCreatorResult | null; error: string | null };

/**
 * TikTok privacy + interaction settings, driven by creator_info/query for the
 * selected TikTok accounts. Interactions the creator disabled stay off and
 * locked; duet and stitch only apply to a video post.
 */
export function TikTokSettings({
  clientId,
  accountIds,
  value,
  onChange,
  isPhotoPost,
  disabled,
}: {
  clientId: string;
  accountIds: string[];
  value: TikTokPostSettings;
  onChange: (v: TikTokPostSettings) => void;
  isPhotoPost: boolean;
  disabled?: boolean;
}) {
  const key = accountIds.join(",");
  const [load, setLoad] = React.useState<Load | null>(null);
  const [attempt, setAttempt] = React.useState(0);

  React.useEffect(() => {
    let cancelled = false;
    getTikTokCreatorOptions({ clientId, accountIds: key.split(",") }).then((res) => {
      if (cancelled) return;
      setLoad(res.ok ? { key, result: res.data, error: null } : { key, result: null, error: res.error });
    });
    return () => {
      cancelled = true;
    };
  }, [clientId, key, attempt]);

  const current = load?.key === key ? load : null;
  const opts = current?.result?.options;

  if (!current) {
    return (
      <p className="flex items-center gap-2 text-xs text-muted-foreground">
        <Loader2 className="size-3.5 animate-spin" /> {p.tiktok.loading}
      </p>
    );
  }
  if (!opts) {
    return (
      <div className="flex flex-wrap items-center gap-2 text-xs text-destructive" role="alert">
        <span>{current.error ?? p.tiktok.loadFailed}</span>
        <Button type="button" size="xs" variant="outline" onClick={() => setAttempt((n) => n + 1)}>
          {p.tiktok.retry}
        </Button>
      </div>
    );
  }

  const toggles: { key: "allowComment" | "allowDuet" | "allowStitch"; label: string; locked: boolean }[] = [
    { key: "allowComment", label: p.tiktok.allowComment, locked: opts.commentDisabled },
    ...(isPhotoPost
      ? []
      : [
          { key: "allowDuet" as const, label: p.tiktok.allowDuet, locked: opts.duetDisabled },
          { key: "allowStitch" as const, label: p.tiktok.allowStitch, locked: opts.stitchDisabled },
        ]),
  ];

  return (
    <div id="composer-tiktok" className="space-y-3">
      <h3 className="flex items-center gap-1.5 text-sm font-medium">
        <PlatformIcon platform="TIKTOK" className="size-3.5" /> {p.tiktok.title}
      </h3>
      <div className="space-y-1.5">
        <Label htmlFor="tiktok-privacy" className="flex items-center gap-1">
          {p.tiktok.privacy} <InfoHint>{p.tiktok.auditNote}</InfoHint>
        </Label>
        <Select
          value={value.privacyLevel ?? ""}
          onValueChange={(v) => onChange({ ...value, privacyLevel: v || null })}
          disabled={disabled}
        >
          <SelectTrigger id="tiktok-privacy" size="sm" className="w-64">
            <SelectValue placeholder={p.tiktok.privacyPlaceholder} />
          </SelectTrigger>
          <SelectContent>
            {opts.privacyOptions.map((level) => (
              <SelectItem key={level} value={level}>
                {privacyLabel(level)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        {toggles.map((tg) => (
          <label key={tg.key} className="flex items-center gap-2 text-sm">
            <Switch
              checked={!tg.locked && value[tg.key]}
              onCheckedChange={(checked) => onChange({ ...value, [tg.key]: checked })}
              disabled={disabled || tg.locked}
            />
            {tg.label}
            {tg.locked ? (
              <span className="text-xs text-muted-foreground">({p.tiktok.creatorDisabled})</span>
            ) : null}
          </label>
        ))}
      </div>
      {isPhotoPost ? null : (
        <p className="text-xs text-muted-foreground">
          {opts.maxVideoSec ? p.tiktok.maxDuration(opts.maxVideoSec) : p.tiktok.durationUnknown}
        </p>
      )}
      {current.result?.simulated ? (
        <p className="text-xs text-muted-foreground">{p.tiktok.simulated}</p>
      ) : null}
    </div>
  );
}
