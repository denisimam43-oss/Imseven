export type ProjectType = "PROJECT";
// ONGOING   = proyek sedang dikerjakan (pendapatan BELUM diakui, uang klien = uang muka)
// COMPLETED = sudah serah terima (pendapatan & HPP diakui, sisa tagihan = piutang)
export type ProjectStatus = "ONGOING" | "COMPLETED";

export interface Project {
  id: string;
  name: string;
  type: ProjectType;
  status: ProjectStatus;
  totalValue: number;
  createdAt: number;
  completedAt?: number; // tanggal serah terima
  clientNotes?: string;
  archived?: boolean; // proyek diarsipkan (tidak dihapus agar jejak keuangan tetap ada)
  // Lock budget khusus proyek ini (% dari nilai kontrak). Diatur Owner / Finance.
  // Selisih terhadap porsi standar diambil dari / dikembalikan ke porsi profit proyek.
  budgetLock?: ProjectBudgetLock;

  // DP proyek ini sudah terpakai (sebelum dicatat di aplikasi). DP tetap dihitung sebagai pembayaran klien
  // (sisa tagihan benar), tetapi tidak menambah saldo rekening dan tidak dialokasikan lagi: hanya pelunasan yang dibagi.
  dpUsed?: boolean;

  // ---- Utang Project ----
  // Proyek yang DP-nya sudah terpakai (untuk keperluan lain), sehingga bahan &
  // labour-nya harus didanai dari sumber lain dan ditutup dari pelunasannya.
  isDebtProject?: boolean;
  estMaterial?: number; // estimasi total biaya bahan (default 40% kontrak)
  estLabour?: number; // estimasi total labour (default 13% kontrak)
  expectedSettlementAt?: number; // perkiraan tanggal pelunasan
  // Koreksi saldo "dana HPP proyek" agar sesuai uang yang benar-benar masih ada
  // (mis. DP sudah terpakai -> dana tersedia = 0).
  fundAdjustment?: number;

  // ---- Rencana otomatis (dibuat saat DP masuk) ----
  category?: ProjectCategory;
  paymentScheme?: PaymentScheme;
  // "DP_HPP" = kebijakan DP fokus HPP: DP -> bahan, DP labour, petty cash, dana expense, prive di muka, tak terduga;
  // opex sisa & profit dari pelunasan; profit (Rek 4) baru terisi saat serah terima.
  allocPolicy?: "DP_HPP";
  policyRev?: "V3"; // dibuat saat aturan "seluruh HPP dari DP" aktif (tidak bergantung tanggal DP)
  plan?: ProjectPlan;
}

export type ProjectCategory = "REGULER" | "PREMIUM";
// Skema baku Seven: 2 termin = DP 60% + Pelunasan 40%; 3 termin = DP 30% + DP 2 30% + Pelunasan 40%.
// "50_50" dan "30_40_30" adalah skema lama: tetap terbaca untuk proyek yang sudah ada, tidak ditawarkan lagi.
export type PaymentScheme = "60_40" | "30_30_40" | "50_50" | "30_40_30";

export const CATEGORY_LABEL: Record<ProjectCategory, string> = {
  REGULER: "Reguler",
  PREMIUM: "Premium / All Interior",
};
// Pilihan skema yang ditawarkan di form.
export const SCHEME_LABEL: Partial<Record<PaymentScheme, string>> = {
  "60_40": "2 termin: DP 60% · Pelunasan 40%",
  "30_30_40": "3 termin: DP 30% · DP 2 30% · Pelunasan 40%",
};
export const LEGACY_SCHEME_LABEL: Partial<Record<PaymentScheme, string>> = {
  "50_50": "(lama) DP 50% · Pelunasan 50%",
  "30_40_30": "(lama) DP 30% · Termin 40% · Pelunasan 30%",
};
export const isLegacyScheme = (s: PaymentScheme) => s === "50_50" || s === "30_40_30";

export interface PlannedPayment {
  label: "DP" | "DP 2" | "Termin 2" | "Pelunasan";
  pct: number; // persen dari nilai kontrak
  amount: number;
  due: number; // timestamp jatuh tempo
}

export interface ProjectPlan {
  dpDate: number;
  productionStart: number;
  productionEnd: number;
  installEnd: number;
  handover: number; // rencana serah terima (BAST)
  payments: PlannedPayment[];
  handoverManual?: boolean; // tanggal serah terima diubah manual
}

export type RekeningType = "REK1" | "REK2" | "REK3" | "REK4";

/**
 * REK1 (uang masuk, belum dibagi) dan REK3 (operasional) adalah dua kantong di SATU rekening BCA.
 * Saldo bank BCA = REK1 + REK3; pemindahan di antara keduanya cukup dicatat, tanpa transfer bank.
 */
export const BCA_POCKETS: RekeningType[] = ["REK1", "REK3"];
export const isSameBank = (a?: RekeningType, b?: RekeningType) =>
  !!a && !!b && a !== b && BCA_POCKETS.includes(a) && BCA_POCKETS.includes(b);

export const REKENING_LABEL: Record<RekeningType, string> = {
  REK1: "BCA · Uang Masuk",
  REK2: "Blu · HPP Proyek",
  REK3: "BCA · Operasional",
  REK4: "Bank Jago · Profit",
};

// Data lama (sebelum versi 2). Hanya dipakai untuk migrasi.
export interface IncomeSplits {
  rek2: number;
  rek3: number;
  rek4: number;
}

// DP / TERMIN / PELUNASAN = pembayaran klien. DP_60 & PELUNASAN_40 = format lama.
export type IncomeType =
  | "DP"
  | "TERMIN"
  | "PELUNASAN"
  | "LAINNYA"
  | "DP_60"
  | "PELUNASAN_40"
  | "FEE_DESIGN"; // pendapatan jasa desain (tanpa proyek produksi)

export const INCOME_TYPE_LABEL: Record<IncomeType, string> = {
  DP: "DP",
  TERMIN: "Termin",
  PELUNASAN: "Pelunasan",
  LAINNYA: "Lainnya",
  DP_60: "DP",
  PELUNASAN_40: "Pelunasan",
  FEE_DESIGN: "Fee Design",
};

export type Role = "OWNER" | "FINANCE" | "AKUNTAN";

export const ROLE_LABEL: Record<Role, string> = {
  OWNER: "Owner",
  FINANCE: "Finance & Client Relation",
  AKUNTAN: "Akuntan / Admin Keuangan",
};

/** Persetujuan owner untuk pengeluaran di atas batas (FinanceSettings.approvalLimit). */
export type ApprovalStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface Transaction {
  id: string;
  date: number; // tanggal transaksi sebenarnya (bisa diisi mundur)
  createdAt?: number; // kapan dicatat di aplikasi
  // ---- Jejak audit ----
  createdBy?: string; // nama pengguna yang menginput
  updatedBy?: string; // pengguna terakhir yang mengubah
  updatedAt?: number;
  // Transaksi tidak dihapus, hanya dibatalkan (void) beserta alasannya
  voided?: boolean;
  voidReason?: string;
  voidedBy?: string;
  voidedAt?: number;
  // Bukti transaksi (link foto/Google Drive nota atau bukti transfer)
  evidenceUrl?: string;
  // Persetujuan owner (hanya untuk pengeluaran di atas batas)
  approval?: ApprovalStatus;
  approvedBy?: string;
  approvedAt?: number;
  approvalNote?: string;
  description: string;
  // INCOME   = uang masuk ke salah satu rekening
  // EXPENSE  = uang keluar dari salah satu rekening
  // TRANSFER = pemindahan antar rekening (tidak mengubah total kas)
  type: "INCOME" | "EXPENSE" | "TRANSFER";
  amount: number;
  projectId?: string;

  // INCOME
  incomeType?: IncomeType;
  account?: RekeningType; // rekening tujuan uang masuk (default REK1)
  splits?: IncomeSplits; // format lama, dikonversi saat migrasi

  // EXPENSE
  expenseAccount?: RekeningType;
  expenseCategory?: string;

  // TRANSFER
  fromAccount?: RekeningType;
  toAccount?: RekeningType;
  parentId?: string; // transfer alokasi otomatis yang berasal dari satu uang masuk

  supportId?: string; // terkait talangan / subsidi silang
  isAdjustment?: boolean; // penyesuaian saldo (rekonsiliasi), bukan omset/biaya
  isOpening?: boolean; // saldo pembukaan sistem (juga isAdjustment, tidak masuk omset/biaya)
  lossCause?: LossCause; // sebab biaya kontingensi (kerugian yang tidak direncanakan)
  overCap?: boolean; // biaya kontingensi yang disetujui melewati plafon proyek
  pending?: boolean; // TRANSFER arahan yang belum dikerjakan admin di bank (belum mengubah saldo)
  dpUsed?: boolean; // INCOME DP/termin yang uangnya sudah terpakai (atau EXPENSE yang dulu dibayar darinya): tercatat di proyek, tetapi tidak mengubah saldo rekening
  clientName?: string; // nama klien untuk pendapatan tanpa proyek (Fee Design)
}

// Inter-Project Support (Subsidi Silang / Talangan Antar Proyek)
export interface ProjectSupport {
  id: string;
  fromProjectId?: string;
  fromProjectName: string;
  toProjectId?: string;
  toProjectName: string;
  amount: number;
  description: string;
  date: number;
  status: "OUTSTANDING" | "RETURNED";
  returnedAt?: number;
  account?: RekeningType; // rekening sumber dana (default REK2)
  toAccount?: RekeningType; // rekening penerima (default sama dengan sumber)
  dueDate?: number; // jatuh tempo pengembalian (diatur manual; kosong = belum ditentukan)
}

// ---------- Kewajiban & Aset Tetap ----------

export type LiabilityKind = "SUPPLIER" | "REFUND" | "KREDIT" | "INVESTOR" | "LEGAL" | "LAINNYA";

export const LIABILITY_KIND_LABEL: Record<LiabilityKind, string> = {
  SUPPLIER: "Utang supplier / vendor",
  REFUND: "Refund klien",
  KREDIT: "Kredit / cicilan",
  INVESTOR: "Dana investor",
  LEGAL: "Kontrak legal",
  LAINNYA: "Lainnya",
};

/**
 * Kewajiban di luar uang muka pelanggan dan talangan antar proyek
 * (keduanya sudah dihitung otomatis dari transaksi proyek).
 */
export interface Liability {
  id: string;
  name: string;
  kind: LiabilityKind;
  outstanding: number; // sisa yang masih harus dibayar (sisa pokok)
  monthlyPayment: number; // cicilan / imbal hasil per bulan (0 bila tidak rutin)
  dueDay?: number; // tanggal jatuh tempo tiap bulan (1-31)
  inFixedExpense?: boolean; // pembayaran bulanannya sudah termasuk di "biaya tetap" pada pengaturan
  notes?: string;
  createdAt: number;
  settled?: boolean;
}

export type AssetCategory = "KENDARAAN" | "MESIN" | "PERALATAN" | "KOMPUTER" | "FURNITUR" | "LAINNYA";

export const ASSET_CATEGORY_LABEL: Record<AssetCategory, string> = {
  KENDARAAN: "Kendaraan",
  MESIN: "Mesin produksi",
  PERALATAN: "Peralatan kerja",
  KOMPUTER: "Komputer & elektronik",
  FURNITUR: "Furnitur kantor / workshop",
  LAINNYA: "Lainnya",
};

/** Umur ekonomis usulan (bulan). Ini usulan akuntansi, bukan ketentuan pajak: sesuaikan dengan konsultan pajak. */
export const ASSET_DEFAULT_LIFE_MONTHS: Record<AssetCategory, number> = {
  KENDARAAN: 96,
  MESIN: 96,
  PERALATAN: 48,
  KOMPUTER: 48,
  FURNITUR: 48,
  LAINNYA: 48,
};

export interface FixedAsset {
  id: string;
  name: string;
  category: AssetCategory;
  purchaseDate: number;
  cost: number; // harga beli (boleh perkiraan, lihat estimated)
  usefulLifeMonths: number; // 0 = tidak disusutkan
  salvageValue: number; // nilai sisa di akhir umur ekonomis
  estimated?: boolean; // harga masih perkiraan
  notes?: string;
}

export type FilterPeriod = "THIS_CUTOFF" | "LAST_CUTOFF" | "7_DAYS" | "THIS_MONTH" | "6_MONTHS" | "THIS_YEAR";

// ---------- Pengaturan keuangan (bisa diubah di aplikasi) ----------

/** Porsi alokasi setiap uang masuk, dalam persen (total 100). */
export interface ProjectBudgetLock {
  bahan: number; // % nilai kontrak
  labour: number; // % nilai kontrak
  kontingensi: number; // % nilai kontrak
  note: string; // alasan
  by: string;
  at: number;
  policy?: "V2" | "V3"; // proyek lama yang dipindah ke kebijakan Des 2026 (V3 = seluruh HPP dari DP)
}

export interface AllocationShares {
  bahan: number; // HPP bahan            -> Rek 2
  labour: number; // HPP labour/tukang   -> Rek 2
  ops: number; // operasional kantor     -> Rek 3
  kontingensi: number; //                -> Rek 3
  prive: number; //                      -> Rek 3
  expense: number; // biaya tetap/bulan  -> Rek 3
  profit: number; //                     -> Rek 4
}

export interface FinanceSettings {
  shares: AllocationShares;
  monthlyExpense: number; // biaya tetap (gaji, sewa, dll) per bulan
  monthlyOffice: number; // biaya operasional kantor per bulan
  avgProjectValue: number; // rata-rata nilai kontrak (0 = hitung otomatis)
  recoveryMonths: number; // target lama menutup lubang utang project
  slotValue: number; // nilai 1 slot kapasitas (Rp)
  slotsPerPeriod: number; // kapasitas produksi penuh per periode
  baseWorkdays: number; // hari kerja periode penuh
  closedThrough?: string; // periode terakhir yang sudah tutup buku, mis. "2026-11"
  approvalLimit: number; // pengeluaran di atas nominal ini wajib persetujuan owner
  requireEvidence: boolean; // wajib mengisi link bukti untuk pengeluaran & pembayaran klien
  openingDate?: number; // tanggal saldo pembukaan sistem (saldo bank pada hari itu)
  contingencyCapPct: number; // plafon kerugian per proyek (% nilai kontrak); di atasnya perlu persetujuan
  emergencyMonths: number; // target dana darurat operasional, dalam bulan kebutuhan tetap
  dpLabourPct: number; // kebijakan DP: persen dari total labour yang dibayar dari DP (15-20)
  privePct: number; // hak prive per proyek (% nilai kontrak); shares.prive % diambil dari DP, sisanya dari profit setelah serah terima
  priveFullOmset: number; // omset periode minimal agar prive boleh dicairkan penuh
  priveReducedPct: number; // batas pencairan prive (% omset) selama omset di bawah ambang
  policyV3From?: number; // aturan "seluruh HPP 53% dari DP" aktif sejak ts ini; proyek yang dibuat sebelumnya tetap memakai aturan Des 2026 awal
  policyV2From?: number; // kebijakan Des 2026 aktif sejak ts ini; proyek yang dibuat sebelumnya tetap memakai kebijakan lama
  policyJan2027From?: number; // Prinsip Keuangan 2 Januari 2027 diterapkan (porsi ops 2 / biaya tetap 13,5 / profit 19,5, semua pengeluaran disetujui Owner)
  monthlyRevenueTarget: number; // target omzet per bulan (periode cut-off), acuan laporan dan target periode
  targetCostPct: number; // target total biaya (% omzet): HPP + operasional + biaya tetap + biaya tak terduga
}

export const DEFAULT_SETTINGS: FinanceSettings = {
  // Prinsip Keuangan Seven Interior (disahkan Owner 2 Januari 2027):
  // DP 60% = bahan 43 + labour 10 + prive 7. Pelunasan 40% = operasional 2 + biaya tetap (expense) 13,5 + kontingensi 5 + profit 19,5.
  // (Des 2026: ops 5, biaya tetap 10, profit 20.)
  shares: { bahan: 43, labour: 10, ops: 2, kontingensi: 5, prive: 7, expense: 13.5, profit: 19.5 },
  monthlyExpense: 66349500, // pos Expense: gaji tim, gaji direksi, cicilan kendaraan, bagi hasil investor
  monthlyOffice: 9008767, // pos Operasional: kantor, fasilitas, marketing
  avgProjectValue: 0,
  recoveryMonths: 6,
  slotValue: 30000000,
  slotsPerPeriod: 12,
  baseWorkdays: 26,
  approvalLimit: 0, // Prinsip Keuangan Jan 2027: semua pengeluaran disetujui Owner
  requireEvidence: true,
  contingencyCapPct: 7,
  emergencyMonths: 1,
  dpLabourPct: 50,
  privePct: 7,
  priveFullOmset: 300000000,
  priveReducedPct: 5,
  monthlyRevenueTarget: 500000000,
  targetCostPct: 77,
};

// ---------- Log aktivitas (audit trail) ----------

/** Durasi standar (hari kerja) setelah DP / kick off. */
export const DURATIONS: Record<ProjectCategory, { produksi: number; instalasi: number }> = {
  REGULER: { produksi: 7, instalasi: 1 },
  PREMIUM: { produksi: 10, instalasi: 3 },
};

// ---------- Jejak perubahan ----------

export type AuditAction =
  | "TX_ADD"
  | "TX_EDIT"
  | "TX_DELETE"
  | "PAYMENT"
  | "TRANSFER_CONFIRM"
  | "PROJECT_ADD"
  | "PROJECT_STATUS"
  | "PROJECT_DELETE"
  | "SUPPORT"
  | "BALANCE_ADJUST"
  | "OPENING_BALANCE"
  | "PERIOD_CLOSE"
  | "PERIOD_REOPEN"
  | "SETTINGS"
  | "IMPORT"
  | "TX_VOID"
  | "TX_APPROVE"
  | "TX_REJECT"
  | "LEGACY_UPLOAD"
  | "LIABILITY"
  | "ASSET"
  | "BUDGET_LOCK"
  | "FEE_DESIGN"
  | "DP_USED";

/** Satu baris jejak perubahan: siapa, kapan, apa, nilai sebelum dan sesudah. */
export interface AuditEntry {
  id: string;
  at: number; // waktu kejadian
  actor: string; // pengguna yang melakukan
  role?: Role; // peran pengguna saat melakukan
  action: AuditAction;
  summary: string; // kalimat singkat yang bisa dibaca
  target?: string; // id transaksi / proyek terkait
  before?: Record<string, unknown>;
  after?: Record<string, unknown>;
}

// ---------- Kontingensi (dana tak terduga) per proyek ----------

/** Sebab biaya tak terduga. Dipisah supaya terlihat dari mana kerugian paling sering datang. */
export type LossCause = "INTERNAL" | "VENDOR" | "BISNIS" | "EKSTERNAL";

export const LOSS_CAUSE_LABEL: Record<LossCause, string> = {
  INTERNAL: "Kesalahan internal (karyawan)",
  VENDOR: "Kesalahan tukang / vendor",
  BISNIS: "Keputusan bisnis (mengalah demi klien)",
  EKSTERNAL: "Kejadian eksternal (harga bahan, dll.)",
};
