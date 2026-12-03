/**
 * TikTok API for Business (Marketing API v1.3) — raw shapes we read.
 * Every response is wrapped as { code, message, request_id, data }; code 0 = OK.
 */
export type {
  AdsAd,
  AdsAdGroup,
  AdsCampaign,
  AdsInsightRow,
  AdsInsightsQuery,
  AdsPlatformAdapter,
} from "@/lib/providers/ads-platform/types";

export type TikTokEnvelope<T> = { code?: number; message?: string; request_id?: string; data?: T };

export type TikTokPageInfo = {
  page?: number;
  page_size?: number;
  total_number?: number;
  total_page?: number;
};

export type TikTokListData<T> = { list?: T[]; page_info?: TikTokPageInfo };

export type TikTokCampaign = {
  campaign_id?: string;
  campaign_name?: string;
  objective_type?: string;
  operation_status?: string;
  secondary_status?: string;
  budget?: number | string;
  budget_mode?: string;
  create_time?: string;
};

export type TikTokAdGroup = {
  adgroup_id?: string;
  adgroup_name?: string;
  campaign_id?: string;
  operation_status?: string;
  secondary_status?: string;
  budget?: number | string;
  budget_mode?: string;
};

export type TikTokAd = {
  ad_id?: string;
  ad_name?: string;
  adgroup_id?: string;
  campaign_id?: string;
  operation_status?: string;
  secondary_status?: string;
};

export type TikTokReportRow = {
  dimensions?: Record<string, string | undefined>;
  metrics?: Record<string, string | number | undefined>;
};

export type TikTokTokenData = { access_token?: string; advertiser_ids?: string[]; scope?: number[] };

export type TikTokAdvertiser = { advertiser_id?: string; advertiser_name?: string };
