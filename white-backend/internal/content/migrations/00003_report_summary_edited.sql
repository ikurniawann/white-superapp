-- +goose Up
-- A summary someone edited by hand survives regeneration: Generate keeps it
-- and recomputes only the numbers unless the caller forces a new AI summary.
ALTER TABLE content.reports ADD COLUMN summary_edited boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE content.reports DROP COLUMN summary_edited;
