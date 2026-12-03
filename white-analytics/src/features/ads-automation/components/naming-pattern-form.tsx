"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { toast } from "@/lib/toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { InfoHint } from "@/components/dashboard/info-hint";
import { DEFAULT_NAMING_PATTERN, namingExample } from "@/lib/metrics/ads-audit";
import { toISODate } from "@/lib/dates";
import { updateAdNamingPattern } from "@/features/ads-automation/actions";
import { aa } from "@/features/ads-automation/strings";

/** Settings: campaign naming convention used by the audit's NAMING rule. */
export function NamingPatternForm({ slug, pattern, canManage }: { slug: string; pattern: string | null; canManage: boolean }) {
  const router = useRouter();
  const [value, setValue] = useState(pattern ?? DEFAULT_NAMING_PATTERN);
  const [pending, start] = useTransition();
  const save = (next: string) =>
    start(async () => {
      const res = await updateAdNamingPattern(slug, next);
      if (res.ok) {
        setValue(res.data.pattern ?? DEFAULT_NAMING_PATTERN);
        toast.success(aa.naming.saved);
        router.refresh();
      } else toast.error(res.error);
    });
  const example = namingExample(value, toISODate(new Date()));

  return (
    <Card>
      <CardContent>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(value);
          }}
        >
          <div className="flex items-center gap-1.5">
            <Label htmlFor="ad-naming-pattern">{aa.naming.title}</Label>
            <InfoHint>{aa.naming.hint}</InfoHint>
          </div>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <Input
              id="ad-naming-pattern"
              value={value}
              maxLength={120}
              placeholder={aa.naming.placeholder}
              disabled={!canManage}
              onChange={(e) => setValue(e.target.value)}
              className="sm:max-w-md"
            />
            {canManage ? (
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={pending || !value.trim()}>
                  {aa.naming.save}
                </Button>
                {value !== DEFAULT_NAMING_PATTERN ? (
                  <Button type="button" variant="ghost" size="sm" disabled={pending} onClick={() => save("")}>
                    {aa.naming.reset}
                  </Button>
                ) : null}
              </div>
            ) : null}
          </div>
          <p className="text-xs text-muted-foreground">{aa.naming.example(example)}</p>
        </form>
      </CardContent>
    </Card>
  );
}
