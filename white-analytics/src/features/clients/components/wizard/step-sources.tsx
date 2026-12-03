import Link from "next/link";
import { ArrowRight, Plug } from "lucide-react";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { ConnectionCard } from "@/features/clients/components/connection-card";
import {
  AdAccountsList,
  SeoPropertiesList,
  SocialAccountsList,
} from "@/features/clients/components/resource-lists";
import { WizardNav } from "@/features/clients/components/wizard/wizard-nav";
import { adChannelsFor, sourceSectionsFor, wizardHref, type AdChannel } from "@/features/clients/wizard";
import type { SettingsData } from "@/features/clients/queries";
import { AD_PLATFORM_PROVIDER, type CardProvider } from "@/features/clients/connection-providers";
import { tc } from "@/features/clients/strings";

/**
 * Step 3 — only shows the source sections for the channels picked in step 2.
 * Everything here is optional: the dashboard opens on demo data until a real
 * connection exists, so the operator can always come back later.
 */
export function StepSources({
  clientId,
  slug,
  modules,
  channels,
  settings,
  configured,
}: {
  clientId: string;
  slug: string;
  modules: string[];
  /** ad channels from the wizard URL (may be empty on a resumed link) */
  channels: AdChannel[];
  settings: SettingsData;
  configured: Record<CardProvider, boolean>;
}) {
  const show = sourceSectionsFor(modules);
  const existing = [
    ...settings.adAccounts.map((a) => a.platform),
    ...settings.connections.flatMap((c) =>
      (Object.keys(AD_PLATFORM_PROVIDER) as AdChannel[]).filter((p) => AD_PLATFORM_PROVIDER[p] === c.provider),
    ),
  ];
  const adChannels = adChannelsFor(modules, channels, existing);
  const adProviders = adChannels.map((c) => AD_PLATFORM_PROVIDER[c]).filter((p) => p !== "META");
  const needsMeta = show.social || adChannels.includes("META");
  const providers: CardProvider[] = [
    ...(needsMeta ? (["META"] as const) : []),
    ...(show.social ? (["TIKTOK"] as const) : []),
    ...(show.seo ? (["GOOGLE"] as const) : []),
    ...adProviders,
  ];
  const connectionsOf = (p: CardProvider) => settings.connections.filter((c) => c.provider === p);

  return (
    <div className="space-y-7">
      <p className="text-sm text-muted-foreground">{tc.wizard.sourcesHint}</p>

      {providers.some((p) => !configured[p]) ? (
        <Alert>
          <Plug className="size-4" />
          <AlertTitle>{tc.wizard.setupNeededTitle}</AlertTitle>
          <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
            <span>{tc.wizard.setupNeededDesc}</span>
            <Button asChild size="xs" variant="outline">
              <Link href="/setup">{tc.wizard.setupOpen}</Link>
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {providers.map((p) => (
        <ConnectionCard
          key={p}
          provider={p}
          clientId={clientId}
          slug={slug}
          connections={connectionsOf(p)}
          configured={configured[p]}
          canManage
        >
          {p === "META" && show.social ? (
            <SocialAccountsList clientId={clientId} accounts={settings.socialAccounts} canManage />
          ) : null}
          {p === "GOOGLE" ? <SeoPropertiesList clientId={clientId} properties={settings.seoProperties} canManage /> : null}
        </ConnectionCard>
      ))}

      {adChannels.length > 0 ? (
        <Card>
          <CardContent>
            <AdAccountsList
              clientId={clientId}
              accounts={settings.adAccounts}
              options={settings.adAccountOptions}
              platforms={adChannels}
              canManage
            />
          </CardContent>
        </Card>
      ) : null}

      <WizardNav
        slug={slug}
        back={null}
        submit={
          <Button asChild className="group/nudge">
            <Link href={wizardHref("akses", { slug })}>
              {tc.wizard.configureAccessNext} <ArrowRight className="nudge nudge-x size-4" />
            </Link>
          </Button>
        }
      />
    </div>
  );
}
