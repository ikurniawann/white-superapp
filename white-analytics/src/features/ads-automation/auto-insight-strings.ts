/**
 * Strings for the automatic client analysis: overview panel, cadence control,
 * portfolio attention list and notifications. Bahasa Indonesia, no em dash.
 */
import type { AutoInsightModule, InsightCadence } from "./auto-insight-schedule";

const DAY_MONTH = new Intl.DateTimeFormat("id-ID", {
  weekday: "long",
  day: "numeric",
  month: "short",
  timeZone: "UTC",
});

export const ai = {
  cadence: {
    label: "Analisa otomatis",
    hint: "AI membuat analisa Ringkasan, Social Media, SEO, dan Iklan untuk modul yang punya data. Mingguan berjalan setiap Senin untuk Senin sampai Minggu sebelumnya. Bulanan berjalan setiap tanggal 1 untuk bulan sebelumnya. Analisa yang sudah ada untuk periode yang sama tidak dibuat ulang.",
    options: { OFF: "Mati", WEEKLY: "Mingguan", MONTHLY: "Bulanan" } as Record<InsightCadence, string>,
    saved: "Frekuensi analisa otomatis disimpan",
    /** "Mingguan, berikutnya Senin 7 Des" */
    summary: (cadence: InsightCadence, next: Date | null) =>
      cadence === "OFF" || !next
        ? "Mati"
        : `${ai.cadence.options[cadence]}, berikutnya ${DAY_MONTH.format(next)}`,
  },
  panel: {
    title: "Analisa otomatis",
    hint: "Analisa AI terbaru dari jadwal otomatis, perubahan KPI dibanding periode sebelumnya, serta temuan audit dan peringatan iklan yang belum selesai.",
    emptyTitle: "Belum ada analisa otomatis",
    emptyOn: (summary: string) => `Analisa pertama dibuat sesuai jadwal: ${summary}.`,
    emptyOff: "Analisa otomatis sedang mati. Nyalakan agar AI menganalisa klien ini secara rutin.",
    open: "Lihat analisa",
    period: (label: string) => `Periode ${label}`,
    modules: "Modul",
    changes: "Perubahan dibanding periode sebelumnya",
    noChanges: "Belum ada data KPI pada periode ini.",
    findings: "Temuan audit terbuka",
    findingsNone: "Tidak ada temuan terbuka",
    noAudit: "Belum ada audit",
    alerts: "Peringatan terbuka",
    alertsNone: "Tidak ada peringatan",
    critical: (n: number) => `${n} kritis`,
    mock: "Contoh analisa (AI belum dikonfigurasi).",
    kpi: {
      spend: "Belanja iklan",
      results: "Hasil iklan",
      followers: "Followers",
      engagement: "Engagement rate",
      clicks: "Klik organik",
    },
  },
  moduleLabel: { OVERVIEW: "Ringkasan", SOCIAL: "Social Media", SEO: "SEO", ADS: "Iklan" } as Record<
    AutoInsightModule,
    string
  >,
  attention: {
    title: "Klien yang perlu perhatian",
    hint: "Diurutkan dari skor audit iklan terendah, peringatan kritis yang belum selesai, dan KPI yang turun dibanding minggu sebelumnya (7 hari terakhir yang lengkap).",
    empty: "Semua klien aman",
    emptyDesc: "Tidak ada skor audit rendah, peringatan kritis, atau KPI yang turun tajam minggu ini.",
    audit: (score: number) => `Skor audit ${score}`,
    alerts: (n: number) => `${n} peringatan kritis`,
    drop: { results: "Hasil iklan", clicks: "Klik organik", engagements: "Engagement" } as Record<
      string,
      string
    >,
    dropLabel: (metric: string, pct: number) => `${metric} turun ${pct}%`,
    open: "Buka",
  },
  notif: {
    title: "Analisa otomatis siap",
    body: (modules: string, period: string) => `Analisa ${modules} untuk ${period} sudah dibuat.`,
  },
  job: {
    skipped: "dilewati",
    noAi: "AI belum dikonfigurasi",
    reason: { "no-data": "tidak ada data", exists: "sudah ada", fresh: "masih segar" } as Record<
      string,
      string
    >,
  },
};
