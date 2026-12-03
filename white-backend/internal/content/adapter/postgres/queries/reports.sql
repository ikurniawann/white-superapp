-- name: UpsertReport :one
-- An edited summary (and the model that wrote it) is kept unless force is
-- set; force writes the new summary and clears the edited flag.
INSERT INTO content.reports (id, client_id, month, data, summary, ai_model, created_by, updated_by)
VALUES (@id, @client_id, @month, @data, @summary, @ai_model, @created_by, @created_by)
ON CONFLICT (client_id, month) DO UPDATE SET
    data = EXCLUDED.data,
    summary = CASE WHEN content.reports.summary_edited AND NOT @force::boolean THEN content.reports.summary ELSE EXCLUDED.summary END,
    ai_model = CASE WHEN content.reports.summary_edited AND NOT @force::boolean THEN content.reports.ai_model ELSE EXCLUDED.ai_model END,
    summary_edited = content.reports.summary_edited AND NOT @force::boolean,
    updated_by = EXCLUDED.updated_by,
    updated_at = now()
RETURNING *;

-- name: GetReport :one
SELECT * FROM content.reports WHERE id = $1 AND client_id = $2;

-- name: GetReportByMonth :one
SELECT * FROM content.reports WHERE client_id = $1 AND month = $2;

-- name: ListReports :many
SELECT * FROM content.reports WHERE client_id = $1 ORDER BY month DESC;

-- name: UpdateReportSummary :one
UPDATE content.reports
SET summary = @summary, summary_edited = true, updated_by = @updated_by, updated_at = now()
WHERE id = @id AND client_id = @client_id
RETURNING *;
