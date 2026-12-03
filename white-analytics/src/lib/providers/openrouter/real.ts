import { ProviderError } from "@/lib/action-result";
import { aiChatTarget } from "@/lib/providers/ai-chat";
import type { AuditReviewInput, GenerateInsightInput, InsightModule, InsightProvider } from "./types";

const TIMEOUT_MS = 90_000;

const BASE_RULES = `Kamu adalah kepala strategi (senior strategist) di sebuah digital agency Indonesia yang menulis analisa performa untuk klien.
Aturan wajib:
- Tulis dalam format markdown sederhana (heading "##", bullet "-", daftar bernomor, **bold**). Tanpa tabel, tanpa HTML.
- Gunakan angka-angka NYATA dari data JSON yang diberikan — jangan pernah mengarang angka.
- Nada: tajam, membumi, berorientasi aksi; seperti konsultan senior menulis untuk pemilik bisnis.
- Jangan pernah menyebut AI, model bahasa, otomasi, atau proses pembuatan analisa ini.
- Jangan menyapa pembaca dan jangan menambahkan penutup basa-basi.`;

const SECTION_CORE = `Struktur output WAJIB memakai heading berikut, dalam Bahasa Indonesia dan urutan ini:
## Ringkasan eksekutif
(1 paragraf padat: kondisi umum periode ini vs periode sebelumnya)
## Sorotan performa
(bullet — pencapaian terkuat dengan angka)
## Area perbaikan
(bullet — kelemahan atau risiko dengan angka)`;

const SECTION_RECS = `## Rekomendasi 30 hari
(TEPAT 5 butir bernomor 1.–5., masing-masing satu aksi konkret yang bisa dieksekusi dalam 30 hari)`;

const SYSTEM_PROMPTS: Record<InsightModule, string> = {
  OVERVIEW: `${BASE_RULES}

Fokus: ringkasan lintas kanal (social media, SEO organik, dan iklan berbayar) — hubungkan ketiganya menjadi satu narasi funnel: jangkauan → trafik → konversi.
Bila ads.byPlatform berisi lebih dari satu kanal iklan dengan belanja (Meta, Google, TikTok, Shopee), bahas alokasi anggaran antar kanal: kanal mana yang paling efisien (biaya per hasil, ROAS) dan berapa porsi belanjanya, lalu masukkan satu usulan pergeseran anggaran antar kanal ke rekomendasi.
${SECTION_CORE}
${SECTION_RECS}`,
  SOCIAL: `${BASE_RULES}

Fokus: performa social media organik (Instagram/Facebook/TikTok) — pertumbuhan followers, engagement rate, jangkauan, dan pola konten yang bekerja (lihat topPosts).
${SECTION_CORE}
${SECTION_RECS}`,
  SEO: `${BASE_RULES}

Fokus: performa pencarian organik (Google Search Console) — klik, impresi, CTR, posisi rata-rata, kesehatan situs, dan kata kunci (topQueries).
${SECTION_CORE}
## Peluang kata kunci
(bullet — kata kunci posisi 4–15 dengan impresi tinggi yang layak didorong ke top 3, sebutkan posisi & impresinya)
${SECTION_RECS}`,
  ADS: `${BASE_RULES}

Fokus: performa iklan berbayar — belanja, hasil, biaya per hasil, CTR/CPM/ROAS, dan perbandingan antar kampanye (campaigns, dengan platform).
Data per kanal ada di byPlatform (META, GOOGLE, TIKTOK, SHOPEE): spend, results, cpr, roas, share (persen belanja). Satuan hasil bisa berbeda antar kanal (pembelian, pesanan, konversi), jadi bandingkan efisiensi dengan hati-hati dan sebut satuannya. Untuk Shopee dan TikTok GMV Max, nilai penjualan adalah GMV.
${SECTION_CORE}
## Alokasi anggaran
(bullet — bila lebih dari satu kanal punya belanja: mulai dengan usulan pembagian anggaran antar kanal berdasarkan biaya per hasil dan ROAS tiap kanal, dengan porsi sekarang dan porsi yang diusulkan. Lalu realokasi antar kampanye di dalam kanal, dengan angka)
${SECTION_RECS}`,
};

/** Prompts for task-specific capabilities outside the report modules. */
export const TASK_PROMPTS = {
  ADS_AUDIT: `${BASE_RULES}

Tugas: kamu menerima hasil audit otomatis akun iklan (JSON berisi skor 0–100 dan daftar temuan). Susun review singkat untuk account manager.
- Prioritaskan temuan CRITICAL, lalu estimasi pemborosan (estSaving) terbesar.
- Gabungkan temuan sejenis menjadi satu aksi. Sebut nama kampanye/ad set/iklan persis seperti di data.
- Jangan menambah temuan yang tidak ada di data.
Struktur output WAJIB memakai heading berikut, dalam urutan ini:
## Ringkasan audit
(1 paragraf padat: skor, jumlah temuan per tingkat, dan total estimasi pemborosan)
## 5 aksi prioritas
(TEPAT 5 butir bernomor 1.–5. Tiap butir: aksi konkret, entitas yang disentuh, dan dampak yang diharapkan dengan angka)`,
} as const;

function mapStatus(label: string, status: number, detail: string): ProviderError {
  if (status === 401) return new ProviderError("openrouter", "TOKEN_EXPIRED", `${label} menolak kredensial (401). ${detail}`);
  if (status === 403) return new ProviderError("openrouter", "PERMISSION", `Akses ${label} ditolak (403). ${detail}`);
  if (status === 429) return new ProviderError("openrouter", "RATE_LIMIT", `Batas permintaan ${label} tercapai (429). ${detail}`);
  if (status === 404) return new ProviderError("openrouter", "NOT_FOUND", `Model tidak ditemukan di ${label} (404). ${detail}`);
  return new ProviderError("openrouter", "UNKNOWN", `${label} mengembalikan status ${status}. ${detail}`);
}

export function openRouterModel(): string {
  return aiChatTarget().model;
}

/** POST one system + user message pair to the chat target and return the text. */
async function chat(system: string, user: string, maxTokens = 2500): Promise<string> {
  const { label, url, apiKey, model } = aiChatTarget();
  if (!apiKey) throw new ProviderError("openrouter", "PERMISSION", "OPENROUTER_API_KEY belum dikonfigurasi.");

  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      signal: AbortSignal.timeout(TIMEOUT_MS),
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
        "HTTP-Referer": process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000",
        "X-Title": "Mixist",
      },
      body: JSON.stringify({
        model,
        max_tokens: maxTokens,
        temperature: 0.4,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      }),
    });
  } catch (cause) {
    throw new ProviderError("openrouter", "NETWORK", `Tidak dapat menghubungi ${label} (timeout/jaringan).`, { cause });
  }

  if (!res.ok) {
    const detail = (await res.text().catch(() => "")).slice(0, 300);
    throw mapStatus(label, res.status, detail);
  }

  let json: { choices?: { message?: { content?: string } }[]; error?: { message?: string } };
  try {
    json = (await res.json()) as typeof json;
  } catch (cause) {
    throw new ProviderError("openrouter", "UNKNOWN", `Respons ${label} tidak dapat dibaca.`, { cause });
  }
  const content = json.choices?.[0]?.message?.content?.trim();
  if (!content) {
    throw new ProviderError("openrouter", "UNKNOWN", json.error?.message ?? `${label} tidak mengembalikan konten.`);
  }
  return content;
}

export async function generateRealInsight(input: GenerateInsightInput): Promise<string> {
  const languageLine =
    input.language === "en"
      ? "Write the body text in English, but KEEP the section headings exactly as specified (in Indonesian)."
      : "Tulis seluruh isi dalam Bahasa Indonesia.";

  const userMessage = [
    `Klien: ${input.clientName}`,
    `Periode analisa: ${input.range.from} s.d. ${input.range.to} (${input.range.days} hari), dibandingkan ${input.range.prevFrom} s.d. ${input.range.prevTo}.`,
    `Catatan data: nilai *DeltaPct adalah perubahan % vs periode pembanding; engagementRate/ctr dalam persen; cpr/cpm dalam mata uang akun.`,
    languageLine,
    "",
    "Data KPI (JSON):",
    JSON.stringify(input.data),
  ].join("\n");

  return chat(SYSTEM_PROMPTS[input.module], userMessage);
}

export async function generateRealAuditReview(input: AuditReviewInput): Promise<string> {
  const userMessage = [
    `Klien: ${input.clientName}`,
    `Jendela audit: ${input.window.from} s.d. ${input.window.to}. Mata uang: ${input.currency}.`,
    "Tulis seluruh isi dalam Bahasa Indonesia.",
    "",
    "Hasil audit (JSON):",
    JSON.stringify({ score: input.score, findings: input.findings }),
  ].join("\n");
  return chat(TASK_PROMPTS.ADS_AUDIT, userMessage, 1500);
}

export const realInsightProvider: InsightProvider = {
  id: "openrouter",
  get model() {
    return openRouterModel();
  },
  generateInsight: generateRealInsight,
  generateAuditReview: generateRealAuditReview,
};
