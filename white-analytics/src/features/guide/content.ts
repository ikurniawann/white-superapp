/**
 * In-app guide content. One source of truth: the full /panduan page and the
 * contextual help sheet in the topbar both render from here.
 *
 * Formulas quoted below must match src/lib/metrics/* — if a formula changes
 * there, change it here too (tests/guide.test.ts checks the ids stay wired).
 */

export type GuideBlock =
  | { kind: "p"; text: string }
  | { kind: "steps"; items: { title: string; text: string }[] }
  | { kind: "list"; items: string[] }
  | { kind: "defs"; items: { term: string; formula?: string; text: string }[] }
  | { kind: "note"; tone: "info" | "warn"; text: string };

export type GuideSection = {
  id: string;
  title: string;
  summary: string;
  blocks: GuideBlock[];
};

import { SEO_SUITE_GUIDE } from "@/features/seo-suite/guide";
import { PUBLISHING_GUIDE } from "@/features/publishing/guide";
import { CONTENT_GUIDE } from "@/features/content/guide";
import { ERP_GUIDE_SECTIONS, erpGuideSectionForPath } from "@/features/erp/guide";

export const GUIDE_SECTIONS: GuideSection[] = [
  {
    id: "mulai",
    title: "Mulai cepat",
    summary: "Tiga langkah dari nol sampai laporan pertama.",
    blocks: [
      {
        kind: "steps",
        items: [
          {
            title: "Buat project",
            text: "Klik “Klien baru” di sidebar. Pilih jenis project (SEO, Social Media, Iklan, atau gabungan). Untuk Iklan, centang kanalnya: Meta, Google, TikTok, atau Shopee. Langkah berikutnya menyesuaikan pilihan itu. Isi nama klien; alamat dashboard dibuat otomatis dari nama.",
          },
          {
            title: "Hubungkan sumber data",
            text: "Di langkah “Sumber data”, hubungkan Meta (Instagram/Facebook/Ads) dan Google (Search Console/GA4). Belum punya kredensial? Lewati saja — dashboard tetap terbuka dengan data demo, dan Anda bisa menghubungkannya nanti lewat Pengaturan Klien.",
          },
          {
            title: "Buat laporan",
            text: "Buka menu Laporan, pilih modul dan periode, lalu unduh PDF. Untuk klien, aktifkan tautan read-only di tab “Link klien” — mereka bisa melihat dashboard tanpa akun.",
          },
        ],
      },
      {
        kind: "note",
        tone: "info",
        text: "Tanda “Data demo” pada sebuah halaman berarti angkanya contoh, bukan data akun Anda. Tanda itu hilang begitu sumber data nyata terhubung.",
      },
    ],
  },
  {
    id: "periode",
    title: "Periode & perbandingan",
    summary: "Cara kerja filter tanggal di kanan atas — berlaku untuk seluruh halaman.",
    blocks: [
      {
        kind: "p",
        text: "Filter tanggal di topbar mengatur SEMUA angka, grafik, dan tabel di halaman yang sedang dibuka. Jadi KPI dan grafik tidak akan pernah berbeda periode.",
      },
      {
        kind: "list",
        items: [
          "Preset cepat: 7, 14, 28, 30, 90 hari, bulan ini, bulan lalu, 12 bulan.",
          "Rentang kustom lewat kalender; periode selalu berakhir kemarin karena data hari berjalan belum lengkap.",
          "Sakelar “vs periode sebelumnya” menghidupkan badge naik/turun. Pembandingnya adalah periode sepanjang sama tepat sebelum periode terpilih.",
        ],
      },
      {
        kind: "note",
        tone: "info",
        text: "Badge hijau tidak selalu berarti baik. Untuk metrik biaya dan posisi, turun justru bagus — sistem sudah membalik warnanya secara otomatis.",
      },
    ],
  },
  {
    id: "social",
    title: "Social Media",
    summary: "Followers, engagement, jangkauan, konten teratas, dan kompetitor.",
    blocks: [
      {
        kind: "p",
        text: "Pilih platform lewat tab (Instagram, Facebook, TikTok). Angka besar di atas adalah KPI utama; sisanya ada di strip tipis di bawahnya.",
      },
      {
        kind: "defs",
        items: [
          {
            term: "Engagement rate",
            formula: "(suka + komentar + bagikan + simpan) ÷ followers × 100",
            text: "Dihitung per postingan, lalu dirata-ratakan untuk periode terpilih.",
          },
          {
            term: "Pertumbuhan followers",
            text: "Selisih followers akhir dan awal periode. Diambil dari snapshot harian, bukan perkiraan.",
          },
          {
            term: "Waktu posting terbaik",
            text: "Peta hari × jam (WIB) berisi rata-rata interaksi. Makin gelap makin tinggi. Gunakan untuk menjadwalkan konten.",
          },
        ],
      },
      {
        kind: "p",
        text: "Halaman Kompetitor membandingkan akun klien dengan akun pesaing. Grafik pertumbuhannya diindeks ke 100 di awal periode supaya akun besar dan kecil bisa dibandingkan adil.",
      },
    ],
  },
  {
    id: "seo",
    title: "SEO",
    summary: "Search Console, GA4, audit teknis, dan peluang kata kunci.",
    blocks: [
      {
        kind: "defs",
        items: [
          { term: "CTR", formula: "klik ÷ impresi × 100", text: "Berapa persen orang yang melihat hasil Anda lalu mengkliknya." },
          {
            term: "Posisi rata-rata",
            formula: "Σ(posisi × impresi) ÷ Σ impresi",
            text: "Dibobot impresi, jadi kata kunci besar lebih berpengaruh. Angka lebih kecil = lebih baik.",
          },
          { term: "Skor kesehatan", formula: "performa 30% + SEO 40% + aksesibilitas 15% + praktik terbaik 15% − penalti isu", text: "Ringkasan satu angka dari audit terakhir." },
        ],
      },
      {
        kind: "p",
        text: "Halaman Kata Kunci punya empat tab peluang yang sudah disaring otomatis:",
      },
      {
        kind: "defs",
        items: [
          { term: "Striking distance", text: "Posisi 4–15 dengan impresi tinggi. Paling cepat memberi hasil — sedikit dorongan bisa masuk 3 besar." },
          { term: "CTR rendah", text: "Sudah di halaman 1 tapi jarang diklik. Biasanya cukup perbaiki judul dan deskripsi halaman." },
          { term: "Menurun", text: "Klik turun ≥30% dibanding periode sebelumnya. Periksa apakah ada perubahan konten atau pesaing baru." },
          { term: "Naik", text: "Klik naik ≥30%. Perkuat yang sedang bekerja." },
        ],
      },
      {
        kind: "p",
        text: "Audit Situs menjalankan Lighthouse (mobile & desktop) sekaligus crawler internal yang memeriksa title, meta description, H1, canonical, gambar tanpa alt, tautan rusak, dan konten tipis. Tombol “Jalankan audit” bekerja tanpa kredensial apa pun.",
      },
      {
        kind: "note",
        tone: "warn",
        text: "Search Console biasanya telat 2–3 hari. Hari yang belum dilaporkan sengaja dibiarkan kosong pada grafik — bukan nol — supaya tidak terbaca seolah trafik anjlok.",
      },
    ],
  },
  {
    id: "ads",
    title: "Iklan berbayar",
    summary: "Belanja, hasil, efisiensi biaya per kanal (Meta, Google, TikTok, Shopee), dan impor CSV.",
    blocks: [
      {
        kind: "defs",
        items: [
          { term: "Biaya / hasil (CPR)", formula: "belanja ÷ hasil", text: "Metrik efisiensi utama. Makin rendah makin baik." },
          { term: "CTR", formula: "klik tautan ÷ impresi × 100", text: "Memakai klik tautan, bukan semua klik — jadi mencerminkan minat sebenarnya." },
          { term: "CPC", formula: "belanja ÷ klik tautan", text: "Biaya per klik tautan." },
          { term: "CPM", formula: "belanja ÷ impresi × 1.000", text: "Biaya per seribu tayangan." },
          { term: "Frekuensi", formula: "impresi ÷ jangkauan", text: "Rata-rata berapa kali satu orang melihat iklan. Di atas 3 biasanya tanda iklan mulai jenuh." },
        ],
      },
      {
        kind: "note",
        tone: "info",
        text: "Kampanye awareness (hasilnya berupa jangkauan) sengaja dikeluarkan dari perhitungan “Hasil” dan CPR, supaya satuannya tidak tercampur dengan konversi.",
      },
      {
        kind: "defs",
        items: [
          { term: "Tab kanal", text: "Klien yang beriklan di lebih dari satu kanal mendapat tab Semua, Meta, Google, TikTok, dan Shopee di halaman Iklan. Tab kanal menyaring semua angka, grafik, tabel, dan peringatan ke kanal itu. Kanal yang belum punya akun tampil sebagai tombol Hubungkan menuju Pengaturan klien." },
          { term: "Perbandingan kanal", formula: "porsi belanja = belanja kanal ÷ total belanja × 100", text: "Tab Semua menampilkan belanja, hasil, biaya per hasil, ROAS, dan porsi belanja tiap kanal. Hasil, biaya per hasil, dan ROAS hanya dihitung dari kampanye konversi. Satuan hasil bisa berbeda antar kanal, misalnya pembelian di Meta dan pesanan di Shopee." },
          { term: "ROAS dan GMV", formula: "ROAS = nilai konversi ÷ belanja kampanye konversi", text: "Shopee dan TikTok GMV Max melaporkan GMV, yaitu nilai penjualan kotor dari pesanan yang diatribusikan ke iklan. Di tab kanal itu labelnya menjadi GMV dan ROAS (GMV). Data Shopee hanya sampai level kampanye, tanpa grup iklan dan iklan." },
        ],
      },
      {
        kind: "p",
        text: "Belum menghubungkan akun? Gunakan “Impor CSV” dengan berkas ekspor dari Meta Ads Manager. Kolom dikenali otomatis (Inggris maupun Indonesia), dan mengimpor berkas yang sama dua kali tidak akan menggandakan data.",
      },
      {
        kind: "defs",
        items: [
          { term: "Peringatan otomatis", text: "Tiap hari hari terakhir dibandingkan dengan 7 hari sebelumnya per kampanye: CPR naik, CTR turun, ROAS turun, belanja melonjak atau berhenti, dan frekuensi di atas 3. Peringatan level waspada dan kritis juga dikirim ke lonceng notifikasi. Butuh volume minimum supaya angka kecil tidak memicu alarm palsu." },
          { term: "Review peringatan", text: "Tombol Review di tiap peringatan: tandai sedang ditangani, selesai, atau abaikan dengan alasan, lalu pilih PIC dan tulis catatan. Peringatan yang sudah selesai atau diabaikan pindah ke tab Riwayat selama 30 hari." },
          { term: "Audit campaign", formula: "skor = 100 − 15 × kritis − 7 × perhatian − 2 × info", text: "Menu Iklan → Audit. Tiap hari setelah sinkronisasi, audit memeriksa 7 hari terakhir: belanja tanpa hasil, pacing budget (di bawah 60% atau di atas 110%), ad set dengan kurang dari 2 materi aktif, CTR di bawah separuh median akun, satu iklan menyerap lebih dari 60% belanja kampanye, kampanye penjualan tanpa nilai pembelian, segmen demografi tanpa hasil, frekuensi ad set di atas 4, nama kampanye di luar pola, dan kampanye aktif tanpa budget atau tanggal mulai. Temuan yang diabaikan tidak mengurangi skor. Status review, PIC, dan catatan terbawa ke audit berikutnya. Temuan yang sudah ditandai selesai tetapi muncul lagi dibuka ulang. Pola nama diatur di Pengaturan klien." },
          { term: "Analisa otomatis", text: "AI menganalisa Ringkasan, Social Media, SEO, dan Iklan sesuai frekuensi klien: mingguan setiap Senin untuk Senin sampai Minggu sebelumnya, atau bulanan setiap tanggal 1 untuk bulan sebelumnya. Modul tanpa data dilewati. Hasilnya tampil di panel “Analisa otomatis” pada Ringkasan klien dan di tab Analisa pada menu Laporan." },
          { term: "Campaign Builder", text: "Menu Iklan → Campaign Builder. Pilih platform (Meta, Google, TikTok, Shopee), isi brief: produk atau penawaran, catatan audiens, budget total, dan periode. AI menyusun objektif, 2–3 ad set untuk uji A/B dengan 3 materi masing-masing, nama sesuai pola klien, dan pembagian budget. Yang sudah Anda ketik tidak ditimpa. Draf juga bisa dibuat dari template, dan draf mana pun bisa disimpan sebagai template." },
          { term: "Perkiraan hasil", formula: "hasil ≈ budget ÷ (CPR histori × faktor jenuh)", text: "CPR dan ROAS 90 hari terakhir klien untuk platform dan objektif yang sama (kalau tidak ada, objektif sama, lalu platform sama, lalu seluruh akun). Faktor jenuh naik 15% tiap budget harian dua kali lipat rata-rata histori, maksimal 2×. Rentang ±15%, ±30%, atau ±50% sesuai banyaknya data. Ad set di bawah budget minimum platform ditandai." },
          { term: "Cek sebelum kirim dan persetujuan", text: "Daftar cek menggabungkan isian wajib dengan aturan audit: nama sesuai pola, UTM di URL tujuan (ditambahkan otomatis saat disimpan), minimal 2 materi per ad set, budget di atas minimum platform, dan tanggal. Draf lalu diajukan untuk persetujuan dan disetujui manager lain; admin boleh menyetujui draf sendiri. Mengubah draf yang sudah disetujui membuatnya perlu disetujui ulang. Meta dikirim lewat API dalam status dijeda selama izin ads_management ada; tanpa izin itu, dan untuk Google, TikTok, serta Shopee, pengiriman berupa simulasi dan CSV bisa diunduh untuk bulk upload. Setelah sinkronisasi harian, draf terkirim ditautkan ke kampanye aslinya dan performanya tampil di halaman draf." },
        ],
      },
    ],
  },
  {
    id: "konten-ai",
    title: "Brand Kit & Studio Desain AI",
    summary: "Memori brand untuk semua fitur AI, konsep desain, dan gambar.",
    blocks: [
      {
        kind: "steps",
        items: [
          { title: "Isi Brand Kit", text: "Menu Konten → Brand Kit. Warna, font, logo, tone of voice, audiens, do & don't, kata kunci, hashtag, dan contoh caption. Semua fitur AI (desain, caption, campaign) memakai data ini sebagai acuan." },
          { title: "Buat desain dengan AI", text: "Menu Konten → Studio Desain AI. Tulis brief dan pilih format. AI menyusun layout (judul, subjudul, CTA, komposisi, palet) sebagai brief untuk desainer, lalu membuat gambar on-brand. Simpan ke Pustaka Media untuk dipakai di komposer." },
          { title: "Tulis ulang caption", text: "Tombol AI di editor caption (papan konten dan komposer) memberi 3 variasi sesuai tone brand. Pilih “Pakai”, lalu simpan seperti biasa." },
        ],
      },
      { kind: "note", tone: "info", text: "Tanpa kunci AI, atau untuk klien demo, hasil dibuat secara lokal dari template brand. Teks AI bisa memakai OpenRouter atau Ollama, sedangkan gambar AI sungguhan membutuhkan kunci OpenRouter." },
    ],
  },
  {
    id: "laporan",
    title: "Laporan & tautan klien",
    summary: "PDF untuk dikirim, atau dashboard read-only untuk dibuka klien.",
    blocks: [
      {
        kind: "steps",
        items: [
          { title: "Buat laporan PDF", text: "Menu Laporan → tab “Buat laporan”. Pilih modul, periode mengikuti filter global, lalu buat draft. Angka dibekukan saat draft dibuat." },
          { title: "Cek dan finalkan", text: "Buka laporan dari tab Riwayat. Koreksi teks analisa, butir rencana aksi, dan catatan per modul, atau sembunyikan bagian yang tidak perlu. Angka tidak bisa diubah; “Muat ulang angka” mengambil data sinkron terbaru. PDF draft bertanda air DRAFT. Setelah “Finalkan”, PDF bersih dan laporan tidak bisa diubah lagi." },
          { title: "Ringkasan strategis", text: "Analisa naratif berbasis angka periode terpilih. Bisa disertakan ke dalam PDF." },
          { title: "Tautan klien", text: "Tab “Link klien” → aktifkan, salin URL. Tambahkan PIN 6 digit bila perlu. Klien hanya bisa melihat; tidak ada tombol ubah dan tidak ada data akun lain." },
          { title: "Analisa otomatis", text: "Panel “Analisa otomatis” di Ringkasan klien menampilkan analisa AI terbaru, perubahan KPI dibanding periode sebelumnya, temuan audit terbuka, dan peringatan terbuka. Manager memilih frekuensinya di panel itu: Mati, Mingguan, atau Bulanan. Klien yang paling perlu perhatian muncul di halaman Portofolio." },
          { title: "Laporan otomatis", text: "Tab Riwayat → Laporan otomatis. Atur jadwal mingguan (tiap Senin, untuk minggu lalu) atau bulanan (tiap tanggal 1, untuk bulan lalu). Laporan dan ringkasan AI dibuat sendiri sebagai draft, lalu manager klien mendapat notifikasi “Laporan perlu dicek”. “Jalankan sekarang” membuat laporan periode terakhir saat itu juga." },
        ],
      },
    ],
  },
  {
    id: "akses",
    title: "Akses & peran",
    summary: "Siapa boleh melihat dan mengubah apa.",
    blocks: [
      {
        kind: "defs",
        items: [
          { term: "Admin", text: "Akses penuh ke semua klien, bisa membuat/menghapus klien dan mengelola user." },
          { term: "Anggota", text: "Hanya melihat klien tempat ia didaftarkan." },
          { term: "Manajer (per klien)", text: "Boleh mengubah pengaturan klien tersebut." },
          { term: "Viewer (per klien)", text: "Hanya melihat." },
        ],
      },
      {
        kind: "note",
        tone: "info",
        text: "Menonaktifkan user di Manajemen User langsung berlaku pada permintaan berikutnya — sesi lamanya ikut ditolak.",
      },
      {
        kind: "p",
        text: "Setiap aksi yang berhasil atau gagal diiringi nada singkat. Bisa dimatikan lewat menu akun di kiri bawah → “Suara”.",
      },
    ],
  },
  PUBLISHING_GUIDE,
  CONTENT_GUIDE,
  SEO_SUITE_GUIDE,
  {
    id: "integrasi",
    title: "Setup awal & integrasi",
    summary: "Kredensial mana yang dibutuhkan, apa yang tetap jalan tanpa kredensial, dan mengapa publikasi butuh App Review.",
    blocks: [
      {
        kind: "p",
        text: "Menu Admin → Setup awal & integrasi menyimpan kredensial level aplikasi (terenkripsi) dan langsung mengaktifkan adapter nyata — tanpa restart. Nilai yang disimpan di sini menang atas variabel .env.",
      },
      {
        kind: "defs",
        items: [
          { term: "Meta (App ID/Secret)", text: "Dipakai untuk OAuth klien, analitik IG/FB, Meta Ads, dan publikasi. Publikasi sungguhan baru berjalan setelah izin instagram_content_publish & pages_manage_posts disetujui lewat App Review dan aplikasi dalam mode Live — sampai saat itu post dikirim lewat simulasi." },
          { term: "Google (Client ID/Secret)", text: "OAuth untuk Search Console dan GA4 per klien." },
          { term: "DataForSEO", text: "Sumber volume kata kunci, SERP harian, backlink, dan overview domain. Bayar per panggilan; gunakan estimator biaya di wizard sebelum menambah banyak kata kunci." },
          { term: "Apify", text: "Data publik lewat actor Apify: posisi SERP harian untuk rank tracker (dipakai bila DataForSEO kosong) dan followers/post publik Instagram, TikTok, Facebook untuk akun klien & kompetitor — tanpa App Review. Bayar per hasil; reach/impressions tetap butuh Meta." },
          { term: "OpenRouter", text: "Model AI untuk teks (ringkasan laporan, Campaign Builder, chatbot) dan pembuatan gambar di Studio Desain. Tanpa kunci AI sama sekali, hasil teks memakai templat." },
          { term: "Ollama (DeepSeek)", text: "Pengganti OpenRouter untuk semua AI teks. Isi OLLAMA_API_KEY di Environment Variables Vercel dan .env server backend, lalu deploy ulang keduanya. Model bawaannya deepseek-v4.1-flash dan bisa diganti lewat OLLAMA_MODEL. Selama kunci ini terisi, Ollama menang atas kunci OpenRouter di wizard. Kosongkan untuk kembali ke OpenRouter." },
          { term: "TikTok (Client key/secret)", text: "Langkah Meta. Aplikasi TikTok for Developers dengan Login Kit dan Content Posting API untuk menerbitkan video atau foto dari composer. Tiap klien lalu klik “Hubungkan TikTok” di Pengaturan Klien. Analitik TikTok tetap lewat Apify (profil dan video publik)." },
          { term: "Google Ads (developer token)", text: "Langkah Iklan. Butuh developer token dari akun manajer (MCC) agency Anda dan Client ID Google dari langkah Google. Token baru hanya bisa membaca akun uji; ajukan Basic Access ke Google agar bisa membaca akun klien. Login customer ID diisi bila akun klien berada di bawah MCC." },
          { term: "TikTok Ads (App ID/Secret)", text: "Langkah Iklan. Butuh aplikasi TikTok for Business milik agency yang sudah disetujui TikTok. Campaign GMV Max untuk TikTok Shop dan Tokopedia ikut terbaca, dengan GMV sebagai nilai penjualan." },
          { term: "Shopee Ads (Partner ID/key)", text: "Langkah Iklan. Butuh aplikasi Shopee Open Platform milik agency yang sudah disetujui Shopee. Pemilik toko memberi izin lewat halaman Shopee; izin itu berlaku sampai satu tahun lalu perlu diulang. Data Shopee hanya sampai level campaign." },
        ],
      },
      { kind: "note", tone: "info", text: "Tanpa satu pun kredensial, seluruh aplikasi tetap bisa dipakai dengan data demo — cocok untuk onboarding tim sebelum kredensial siap." },
      { kind: "note", tone: "info", text: "Google, TikTok, dan Shopee meninjau aplikasi Anda sebelum membuka akses API, dan prosesnya bisa makan beberapa minggu. Ajukan lebih awal. Sampai kuncinya terisi, kanal iklan itu memakai data demo, termasuk saat Anda menekan “Simulasikan koneksi”." },
      { kind: "note", tone: "warn", text: "TikTok mengambil media langsung dari URL file (PULL_FROM_URL). Domain atau URL prefix tempat media disimpan wajib diverifikasi dulu di portal developer TikTok. Tanpa itu, setiap post TikTok ditolak." },
      { kind: "note", tone: "warn", text: "Sebelum app lolos audit TikTok, post hanya bisa terbit dengan privasi “Hanya saya” (SELF_ONLY) dan akun tujuan harus privat. Setelah lolos audit, pilihan privasi lain di composer baru bisa dipakai." },
      { kind: "note", tone: "warn", text: "Saat Ollama aktif, data yang diproses AI (angka laporan, memo keuangan, data kandidat, kinerja karyawan, dan chat lead) dikirim ke server ollama.com. Pastikan kebijakan datanya sudah dicek sebelum dipakai untuk data klien." },
    ],
  },
];

export const GUIDE_IDS = GUIDE_SECTIONS.map((s) => s.id);

/** The two tutorials: Digital Marketing at /panduan, ERP at /panduan/erp. */
export type GuideTrack = "marketing" | "erp";

export const GUIDE_TRACKS: Record<GuideTrack, { href: string; sections: GuideSection[] }> = {
  marketing: { href: "/panduan", sections: GUIDE_SECTIONS },
  erp: { href: "/panduan/erp", sections: ERP_GUIDE_SECTIONS },
};

/** ERP pages, and the ERP tutorial itself, use the ERP track. */
export function guideTrackForPath(pathname: string): GuideTrack {
  return /^\/(erp|panduan\/erp)(\/|$)/.test(pathname) ? "erp" : "marketing";
}

/** Which guide section is most useful for the page currently open. */
export function guideSectionForPath(pathname: string): string {
  if (guideTrackForPath(pathname) === "erp") return erpGuideSectionForPath(pathname);
  if (pathname === "/clients/new") return "mulai";
  if (pathname.startsWith("/setup")) return "integrasi";
  if (pathname.includes("/publish")) return "publikasi";
  if (/\/content\/(brand|studio)(\/|$)/.test(pathname)) return "konten-ai";
  if (pathname.includes("/content")) return "konten";
  if (pathname.includes("/social")) return "social";
  if (/\/seo\/(research|rank|backlinks|competitors)(\/|$)/.test(pathname)) return "seo-suite";
  if (pathname.includes("/seo")) return "seo";
  if (pathname.includes("/ads")) return "ads";
  if (pathname.includes("/reports")) return "laporan";
  if (pathname.includes("/settings")) return "akses";
  if (pathname.startsWith("/admin")) return "akses";
  return "mulai";
}

export function getGuideSection(id: string): GuideSection | undefined {
  return [...GUIDE_SECTIONS, ...ERP_GUIDE_SECTIONS].find((s) => s.id === id);
}

/** Anchor of a section inside the full tutorial it belongs to. */
export function guideHref(id: string): string {
  const track = ERP_GUIDE_SECTIONS.some((s) => s.id === id) ? "erp" : "marketing";
  return `${GUIDE_TRACKS[track].href}#${id}`;
}
