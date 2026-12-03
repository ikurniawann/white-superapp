/**
 * Google Ads API (REST) — raw shapes we read from `googleAds:searchStream`.
 * JSON field names are camelCase; int64 values arrive as strings.
 */
export type {
  AdsAd,
  AdsAdGroup,
  AdsCampaign,
  AdsInsightRow,
  AdsInsightsQuery,
  AdsPlatformAdapter,
} from "@/lib/providers/ads-platform/types";

export type GoogleAdsCredentials = {
  accessToken: string;
  developerToken: string;
  /** manager (MCC) account id, digits only; optional */
  loginCustomerId?: string | null;
};

export type GaqlRow = {
  campaign?: { id?: string; name?: string; status?: string; advertisingChannelType?: string };
  campaignBudget?: { amountMicros?: string };
  adGroup?: { id?: string; name?: string; status?: string };
  adGroupAd?: { status?: string; ad?: { id?: string; name?: string } };
  metrics?: {
    costMicros?: string;
    impressions?: string;
    clicks?: string;
    conversions?: number | string;
    conversionsValue?: number | string;
  };
  segments?: { date?: string };
};

/** One element of the searchStream JSON array. */
export type SearchStreamBatch = { results?: GaqlRow[]; fieldMask?: string; requestId?: string };

export type GoogleAdsErrorBody = {
  error?: {
    code?: number;
    message?: string;
    status?: string;
    details?: { errors?: { errorCode?: Record<string, string>; message?: string }[] }[];
  };
};
