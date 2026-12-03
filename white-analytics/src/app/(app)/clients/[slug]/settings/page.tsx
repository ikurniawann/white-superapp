import type { Metadata } from "next";
import { CheckCircle2, CircleAlert, FlaskConical } from "lucide-react";
import { Alert, AlertTitle } from "@/components/ui/alert";
import { Card, CardContent } from "@/components/ui/card";
import { PageHeader, Section } from "@/components/dashboard/page-header";
import { ClientProfileForm } from "@/features/clients/components/client-profile-form";
import { ConnectionCard } from "@/features/clients/components/connection-card";
import { DangerZone } from "@/features/clients/components/danger-zone";
import { DemoModeCard } from "@/features/clients/components/demo-mode-card";
import { MembersSection } from "@/features/clients/components/members-section";
import { AdAccountsList, SeoPropertiesList, SocialAccountsList } from "@/features/clients/components/resource-lists";
import { ShareSection } from "@/features/clients/components/share-section";
import { NamingPatternForm } from "@/features/ads-automation/components/naming-pattern-form";
import { AutoInsightCadenceForm } from "@/features/ads-automation/components/auto-insight-cadence-form";
import { aa } from "@/features/ads-automation/strings";
import { getClientSettings, listUserOptions } from "@/features/clients/queries";
import { getConnectionConfigured } from "@/features/clients/connection-config";
import { CARD_PROVIDERS, CONNECTION_PROVIDERS, providerFromConnectedParam } from "@/features/clients/connection-providers";
import { requireClientAccess, requireUser } from "@/lib/rbac";
import { t } from "@/i18n/id";
import { tc } from "@/features/clients/strings";
import { withClientMode } from "@/lib/client-mode";

export async function generateMetadata(props: PageProps<"/clients/[slug]/settings">): Promise<Metadata> {
  const { slug } = await props.params;
  const { client } = await requireClientAccess(slug);
  return { title: `${client.name} · ${t.settings.title}` };
}

const ERROR_MESSAGES: Record<string, string> = {
  oauth_state: tc.settings.oauthState,
  oauth_denied: tc.settings.oauthDenied,
  unauthorized: t.auth.unauthorized,
  RATE_LIMIT: t.errors.RATE_LIMIT,
  TOKEN_EXPIRED: t.errors.TOKEN_EXPIRED,
  PERMISSION: t.errors.PERMISSION,
  NOT_FOUND: t.errors.NOT_FOUND,
  NETWORK: t.errors.NETWORK,
  UNKNOWN: t.errors.UNKNOWN,
};

async function ClientSettingsPageInner(props: PageProps<"/clients/[slug]/settings">) {
  const [{ slug }, sp] = await Promise.all([props.params, props.searchParams]);
  const [{ client, canManage }, user] = await Promise.all([requireClientAccess(slug), requireUser()]);
  const isAdmin = user.role === "ADMIN";

  const [settings, userOptions] = await Promise.all([
    getClientSettings(client.id),
    canManage ? listUserOptions() : Promise.resolve([]),
  ]);

  const configured = getConnectionConfigured();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "";

  const connected = providerFromConnectedParam(typeof sp.connected === "string" ? sp.connected : undefined);
  const errorKey = typeof sp.error === "string" ? sp.error : undefined;
  const showDemoNotice = sp.demo === "1";

  return (
    <>
      <PageHeader eyebrow={client.name} title={t.settings.title} description={t.settings.subtitle} />

      {connected ? (
        <Alert className="border-[color-mix(in_oklab,var(--status-good)_35%,transparent)] py-2 [&>svg]:text-[var(--status-good)]">
          <CheckCircle2 className="size-4" />
          <AlertTitle className="text-xs font-medium">{CONNECTION_PROVIDERS[connected].connectedMessage}</AlertTitle>
        </Alert>
      ) : null}
      {showDemoNotice ? (
        <Alert className="border-dashed bg-muted/40 py-2">
          <FlaskConical className="size-4" />
          <AlertTitle className="text-xs font-medium">{t.settings.notConfigured}</AlertTitle>
        </Alert>
      ) : null}
      {errorKey ? (
        <Alert variant="destructive" className="py-2">
          <CircleAlert className="size-4" />
          <AlertTitle className="text-xs font-medium">{ERROR_MESSAGES[errorKey] ?? t.errors.UNKNOWN}</AlertTitle>
        </Alert>
      ) : null}

      <Section title={t.settings.profile} description={tc.settings.profileDesc}>
        <ClientProfileForm
          client={{
            id: client.id,
            name: client.name,
            slug: client.slug,
            description: client.description,
            industry: client.industry ?? "",
            websiteUrl: client.websiteUrl ?? "",
            currency: client.currency,
            timezone: client.timezone,
          }}
          canManage={canManage}
        />
      </Section>

      <Section title={t.settings.connections} description={t.settings.connectionsDesc}>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {CARD_PROVIDERS.map((provider) => (
            <ConnectionCard
              key={provider}
              provider={provider}
              clientId={client.id}
              slug={client.slug}
              connections={settings.connections.filter((c) => c.provider === provider)}
              configured={configured[provider]}
              canManage={canManage}
            >
              {provider === "META" ? (
                <SocialAccountsList clientId={client.id} accounts={settings.socialAccounts} canManage={canManage} />
              ) : provider === "GOOGLE" ? (
                <SeoPropertiesList clientId={client.id} properties={settings.seoProperties} canManage={canManage} />
              ) : null}
            </ConnectionCard>
          ))}
          <Card>
            <CardContent>
              <AdAccountsList
                clientId={client.id}
                accounts={settings.adAccounts}
                options={settings.adAccountOptions}
                canManage={canManage}
              />
            </CardContent>
          </Card>
        </div>
      </Section>

      <Section title={aa.naming.section}>
        <div className="grid items-start gap-4 lg:grid-cols-2">
          <NamingPatternForm slug={client.slug} pattern={client.adNamingPattern} canManage={canManage} />
          <AutoInsightCadenceForm slug={client.slug} cadence={client.autoInsight} canManage={canManage} />
        </div>
      </Section>

      {canManage ? (
        <Section title={t.settings.members} description={t.settings.membersDesc}>
          <MembersSection clientId={client.id} members={settings.members} candidates={userOptions} canManage={canManage} />
        </Section>
      ) : null}

      <Section title={t.reports.share} description={t.reports.shareDesc}>
        <ShareSection
          clientId={client.id}
          slug={client.slug}
          shareEnabled={client.shareEnabled}
          hasPin={client.sharePinHash != null}
          shareModules={client.shareModules}
          appUrl={appUrl}
          canManage={canManage}
        />
      </Section>

      {isAdmin ? (
        <Section title={tc.settings.demoTitle} description={tc.settings.demoDesc}>
          <DemoModeCard clientId={client.id} isDemo={client.isDemo} />
        </Section>
      ) : null}

      {isAdmin ? (
        <Section title={t.settings.danger} description={t.settings.dangerDesc}>
          <DangerZone clientId={client.id} slug={client.slug} name={client.name} />
        </Section>
      ) : null}
    </>
  );
}

/** Klien demo dirender dalam mode demo: adapter mock + DemoBanner walau kredensial asli terpasang. */
export default async function ClientSettingsPage(props: Parameters<typeof ClientSettingsPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => ClientSettingsPageInner(props));
}
