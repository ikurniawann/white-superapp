/**
 * Shopee Open Platform v2 — raw shapes we read. Every response carries
 * `error` ("" = OK), `message`, `request_id` and, for most calls, `response`.
 */
export type {
  AdsCampaign,
  AdsInsightRow,
  AdsInsightsQuery,
  AdsPlatformAdapter,
} from "@/lib/providers/ads-platform/types";

export type ShopeeEnvelope<T> = { error?: string; message?: string; request_id?: string; response?: T };

export type ShopeeCredentials = {
  partnerId: string;
  partnerKey: string;
  baseUrl: string;
  accessToken: string;
};

export type ShopeeCampaignIdList = {
  has_next_page?: boolean;
  campaign_list?: { ad_type?: string; campaign_id?: number | string }[];
};

export type ShopeeCampaignSetting = {
  campaign_id?: number | string;
  common_info?: {
    ad_type?: string;
    ad_name?: string;
    campaign_status?: string;
    campaign_placement?: string;
    bidding_method?: string;
    campaign_budget?: number;
    campaign_duration?: { start_time?: number; end_time?: number };
  };
};

export type ShopeeDailyMetric = {
  date?: string; // DD-MM-YYYY
  impression?: number;
  clicks?: number;
  expense?: number;
  broad_gmv?: number;
  broad_order?: number;
  direct_gmv?: number;
  direct_order?: number;
};

export type ShopeeCampaignPerformance = {
  shop_id?: number;
  region?: string;
  campaign_list?: {
    campaign_id?: number | string;
    ad_name?: string;
    ad_type?: string;
    metrics_list?: ShopeeDailyMetric[];
  }[];
};

export type ShopeeTokenResponse = {
  access_token?: string;
  refresh_token?: string;
  expire_in?: number;
  error?: string;
  message?: string;
  shop_id?: number;
};
