package app

import (
	"context"
	"strings"
	"unicode/utf8"

	"github.com/syabanf/white-superapp/white-backend/internal/content/domain"
	"github.com/syabanf/white-superapp/white-backend/pkg/apperr"
	"github.com/syabanf/white-superapp/white-backend/pkg/ids"
)

// maxSummaryRunes bounds a hand-edited summary.
const maxSummaryRunes = 20000

// Reports builds the monthly content report per client.
type Reports struct{ Deps }

func NewReports(d Deps) *Reports { return &Reports{d} }

// engagement reads metrics for the month's published items (analytics
// first, the stored snapshot otherwise).
func (r *Reports) engagement(ctx context.Context, clientID string, items []domain.Item) (map[string]domain.PostMetrics, error) {
	var published []publishedRef
	for _, it := range items {
		if it.Status == domain.ItemPublished {
			published = append(published, publishedRef{ID: it.ID, ExternalIDs: it.ExternalIDs})
		}
	}
	return r.Deps.metrics(ctx, clientID, published)
}

// Generate computes the month and writes (or overwrites) its report. When
// the stored summary was edited by hand and force is false, only the numbers
// are recomputed: the edited summary stays and the result has SummaryKept
// set. force writes a fresh AI summary and clears the edited flag.
func (r *Reports) Generate(ctx context.Context, userID, clientID, month string, force bool) (*domain.Report, error) {
	m, ok := domain.ParseMonth(month)
	if !ok {
		return nil, apperr.Field("month", msgMonthInvalid)
	}
	a, err := r.manage(ctx, userID, clientID)
	if err != nil {
		return nil, err
	}
	items, err := r.Store.ListItems(ctx, clientID, domain.ItemFilter{Month: m})
	if err != nil {
		return nil, err
	}
	name := a.Name
	if name == "" {
		name = a.Slug
	}
	metrics, err := r.engagement(ctx, clientID, items)
	if err != nil {
		return nil, err
	}
	data := domain.ComputeReport(m, name, items, metrics, r.now())
	existing, err := r.Store.GetReportByMonth(ctx, clientID, m)
	if err != nil {
		return nil, err
	}
	keep := existing != nil && existing.SummaryEdited && !force
	var summary, model string
	if keep {
		summary, model = existing.Summary, existing.AIModel
	} else if summary, model, err = r.AI.SummarizeReport(ctx, data); err != nil {
		return nil, err
	}
	rep, err := r.Store.UpsertReport(ctx, domain.Report{ID: ids.New(), ClientID: clientID, Month: m, Data: data, Summary: summary, AIModel: model, CreatedBy: &userID}, force)
	if err != nil {
		return nil, err
	}
	// The store also keeps a summary edited after the read above.
	rep.SummaryKept = rep.SummaryEdited
	return rep, nil
}

// UpdateSummary replaces the report's summary with hand-written markdown
// and marks it edited so regeneration keeps it. reportID wins over month;
// one of them is required.
func (r *Reports) UpdateSummary(ctx context.Context, userID, clientID, reportID, month, summary string) (*domain.Report, error) {
	summary = strings.TrimSpace(summary)
	if n := utf8.RuneCountInString(summary); n < 1 || n > maxSummaryRunes {
		return nil, apperr.Field("summary", msgSummaryInvalid)
	}
	if _, err := r.manage(ctx, userID, clientID); err != nil {
		return nil, err
	}
	if reportID == "" {
		m, ok := domain.ParseMonth(month)
		if !ok {
			return nil, apperr.Field("month", msgMonthInvalid)
		}
		rep, err := ensureFound(r.Store.GetReportByMonth(ctx, clientID, m))(msgReportNotFound)
		if err != nil {
			return nil, err
		}
		reportID = rep.ID
	}
	return ensureFound(r.Store.UpdateReportSummary(ctx, clientID, reportID, summary, userID))(msgReportNotFound)
}

func (r *Reports) List(ctx context.Context, userID, clientID string) ([]domain.Report, error) {
	if _, err := r.access(ctx, userID, clientID); err != nil {
		return nil, err
	}
	return r.Store.ListReports(ctx, clientID)
}

func (r *Reports) Get(ctx context.Context, userID, clientID, reportID string) (*domain.Report, error) {
	if _, err := r.access(ctx, userID, clientID); err != nil {
		return nil, err
	}
	return ensureFound(r.Store.GetReport(ctx, clientID, reportID))(msgReportNotFound)
}

func (r *Reports) PDF(ctx context.Context, userID, clientID, reportID string) (*File, error) {
	rep, err := r.Get(ctx, userID, clientID, reportID)
	if err != nil {
		return nil, err
	}
	data, err := r.Renderer.Render(*rep)
	if err != nil {
		return nil, err
	}
	return &File{Name: "laporan-konten-" + rep.Month.String() + ".pdf", ContentType: "application/pdf", Data: data}, nil
}
