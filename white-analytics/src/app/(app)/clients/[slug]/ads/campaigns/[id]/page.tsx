import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { CampaignBuilder } from "@/features/campaigns/components/builder";
import { DraftStatusBadge, SimulatedBadge } from "@/features/campaigns/components/status";
import { PerformanceCard } from "@/features/campaigns/components/performance-card";
import { getBuilderContext, getDraft, getDraftPerformance, getUserName } from "@/features/campaigns/queries";
import { canApproveDraft, todayKey } from "@/features/campaigns/lib";
import { c } from "@/features/campaigns/strings";
import { requireClientAccess, requireUser } from "@/lib/rbac";
import { withClientMode } from "@/lib/client-mode";

export async function generateMetadata(props: PageProps<"/clients/[slug]/ads/campaigns/[id]">): Promise<Metadata> {
  const { slug, id } = await props.params;
  const { client } = await requireClientAccess(slug);
  const draft = await getDraft(client.id, id);
  return { title: `${client.name} · ${draft?.name || c.editTitle}` };
}

async function CampaignDraftPageInner(props: PageProps<"/clients/[slug]/ads/campaigns/[id]">) {
  const { slug, id } = await props.params;
  const [{ client, canManage, role }, user] = await Promise.all([requireClientAccess(slug), requireUser()]);
  const [draft, ctx] = await Promise.all([getDraft(client.id, id), getBuilderContext(client.id)]);
  if (!draft) notFound();
  const base = `/clients/${slug}/ads/campaigns`;
  const [approverName, perf] = await Promise.all([
    getUserName(draft.approvedById),
    draft.status === "SUBMITTED" ? getDraftPerformance(client.id, draft.adCampaignId) : Promise.resolve(null),
  ]);
  const canApprove = canApproveDraft({ status: draft.status, role, isCreator: draft.createdById === user.id });

  return (
    <>
      <PageHeader
        back={{ href: base, label: c.backToList }}
        eyebrow={c.listTitle}
        title={draft.name || c.editTitle}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <span className="label-mono text-muted-foreground">{c.platforms[draft.platform]}</span>
            <DraftStatusBadge status={draft.status} />
            {draft.status === "SUBMITTED" && draft.simulated ? <SimulatedBadge platform={draft.platform} /> : null}
          </div>
        }
      />
      {draft.status === "SUBMITTED" ? <PerformanceCard perf={perf} simulated={draft.simulated} /> : null}
      <CampaignBuilder
        key={draft.updatedAt}
        clientId={client.id}
        slug={slug}
        today={todayKey(new Date(), client.timezone)}
        clientCurrency={client.currency}
        adAccounts={ctx.adAccounts}
        images={ctx.images}
        brand={ctx.brand}
        noAccountGate={ctx.noAccountGate}
        history={ctx.history}
        namingPattern={ctx.namingPattern}
        websiteUrl={ctx.websiteUrl}
        initial={draft}
        canManage={canManage}
        canApprove={canApprove}
        approval={draft.approvedAt ? { name: approverName, at: draft.approvedAt } : null}
      />
    </>
  );
}

/** Klien demo dirender dalam mode demo: AI mock dan pengiriman simulasi. */
export default async function CampaignDraftPage(props: Parameters<typeof CampaignDraftPageInner>[0]) {
  const { slug } = await props.params;
  return withClientMode({ slug }, () => CampaignDraftPageInner(props));
}
