import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { AD_PLATFORMS, CHANNEL_LABEL, type AdPlatform } from "@/features/ads/channels";
import { s } from "@/features/ads/strings";

/**
 * Channel tabs (`?channel=`) for the ads dashboard plus a quiet "Hubungkan"
 * link per channel the client has no account on. Tabs only render when the
 * client runs ads on more than one channel; hrefs are built by the page so the
 * period params carry over.
 */
export function ChannelTabs({
  channels,
  current,
  hrefFor,
  settingsHref,
  canManage,
}: {
  channels: AdPlatform[];
  current: AdPlatform | null;
  hrefFor: (channel: AdPlatform | null) => string;
  settingsHref: string;
  canManage: boolean;
}) {
  const missing = canManage ? AD_PLATFORMS.filter((p) => !channels.includes(p)) : [];
  if (channels.length < 2 && missing.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2">
      {channels.length > 1 ? (
        <Tabs value={current ?? "ALL"} className="min-w-0 overflow-x-auto pb-1 scrollbar-thin">
          <TabsList className="min-w-max" aria-label={s.channelTabsAria}>
            <TabsTrigger value="ALL" asChild>
              <Link href={hrefFor(null)} scroll={false}>
                {s.allChannels}
              </Link>
            </TabsTrigger>
            {channels.map((p) => (
              <TabsTrigger key={p} value={p} asChild>
                <Link href={hrefFor(p)} scroll={false}>
                  {CHANNEL_LABEL[p]}
                </Link>
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      ) : (
        <span />
      )}
      {missing.length > 0 ? (
        <div className="flex flex-wrap items-center gap-1">
          {missing.map((p) => (
            <Button key={p} asChild size="xs" variant="ghost" className="text-muted-foreground">
              <Link href={settingsHref} aria-label={s.connectChannelAria(`${CHANNEL_LABEL[p]} Ads`)}>
                <Plus /> {s.connectChannel(CHANNEL_LABEL[p])}
              </Link>
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  );
}
