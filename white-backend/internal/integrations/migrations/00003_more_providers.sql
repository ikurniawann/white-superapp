-- +goose NO TRANSACTION
-- +goose Up
-- Ad platforms and the TikTok posting app, matching the Prisma
-- ConnectionProvider enum. ADD VALUE stays outside a transaction so the new
-- values are usable right away on every supported Postgres version.
ALTER TYPE integrations.connection_provider ADD VALUE IF NOT EXISTS 'GOOGLE_ADS';
ALTER TYPE integrations.connection_provider ADD VALUE IF NOT EXISTS 'TIKTOK_ADS';
ALTER TYPE integrations.connection_provider ADD VALUE IF NOT EXISTS 'SHOPEE';
ALTER TYPE integrations.connection_provider ADD VALUE IF NOT EXISTS 'TIKTOK';

-- +goose Down
-- Postgres cannot drop enum values; rows using them must be removed first.
SELECT 1;
