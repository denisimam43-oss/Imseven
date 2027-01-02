// Logika keuangan inti Seven Interior (fungsi murni, mudah diuji).
import {
  Project,
  ProjectSupport,
  RekeningType,
  AllocationShares,
  FinanceSettings,
  Transaction,
  REKENING_LABEL,
} from "./types";
import { generateId } from "./utils";
import { atNoon } from "./calendar";
import { isHppCategory, isLabourCategory, isMaterialCategory, isOwnerCategory, isPriveCategory, isReserveCategory } from "./categories";

export const ACCOUNTS: RekeningType[] = ["REK1", "REK2", "REK3", "REK4"];

// ---------- Predikat ----------

/** Uang masuk sungguhan dari klien/pihak luar (bukan talangan, bukan penyesuaian). */
export function isRealIncome(t: Transaction): boolean {
  return t.type === "INCOME" && !t.supportId && !t.isAdjustment;
}

/** Pengeluaran sungguhan (bukan talangan, bukan penyesuaian). */
export function isRealExpense(t: Transaction): boolean {
  return t.type === "EXPENSE" && !t.supportId && !t.isAdjustment;
}

export function isHpp(t: Transaction): boolean {
  return isRealExpense(t) && isHppCategory(t.expenseCategory);
}

/** Pendapatan Fee Design: jasa desain, bukan pembayaran proyek produksi. */
export function isFeeDesign(t: Transaction): boolean {
  return isRealIncome(t) && t.incomeType === "FEE_DESIGN";
}

// ---------- Saldo rekening ----------

/** Efek satu transaksi terhadap saldo tiap rekening. */
export function accountEffects(t: Transaction): Partial<Record<RekeningType, number>> {
  if (t.pending) return {}; // arahan transfer yang belum dikerjakan
  // DP yang sudah terpakai (dan pengeluaran yang dulu dibayar dari DP itu): tercatat di proyek, bukan uang yang ada di rekening
  if (t.dpUsed && (t.type === "INCOME" || t.type === "EXPENSE")) return {};
  if (t.type === "INCOME") return { [t.account || "REK1"]: t.amount };
  if (t.type === "EXPENSE") return { [t.expenseAccount || "REK1"]: -t.amount };
  if (t.type === "TRANSFER" && t.fromAccount && t.toAccount) {
    if (t.fromAccount === t.toAccount) return {};
    return { [t.fromAccount]: -t.amount, [t.toAccount]: t.amount };
  }
  return {};
}

export function computeBalances(transactions: Transaction[]): Record<RekeningType, number> {
  const b: Record<RekeningType, number> = { REK1: 0, REK2: 0, REK3: 0, REK4: 0 };
  for (const t of transactions) {
    const eff = accountEffects(t);
    for (const k of ACCOUNTS) b[k] += eff[k] || 0;
  }
  return b;
}

/** Saldo tiap rekening sampai akhir hari pada tanggal tersebut (transaksi sesudahnya tidak dihitung). */
export function computeBalancesAsOf(
  transactions: Transaction[],
  untilTs: number,
): Record<RekeningType, number> {
  const end = new Date(untilTs);
  end.setHours(23, 59, 59, 999);
  return computeBalances(transactions.filter((t) => t.date <= end.getTime()));
}

/**
 * Saldo pembukaan: menyamakan saldo tiap rekening di aplikasi dengan saldo bank pada
 * sebuah tanggal. Hasilnya penyesuaian bertanda isOpening (juga isAdjustment), jadi tidak
 * dihitung sebagai omset atau biaya. Aman dijalankan ulang: pembukaan lama diabaikan
 * saat menghitung selisih, lalu diganti oleh pemanggil.
 */
export function buildOpeningTransactions(
  existing: Transaction[],
  targets: Record<RekeningType, number>,
  dateTs: number,
): Transaction[] {
  const date = atNoon(dateTs).getTime();
  const base = existing.filter((t) => !t.isOpening);
  const bal = computeBalancesAsOf(base, date);
  const out: Transaction[] = [];
  for (const k of ACCOUNTS) {
    const diff = Math.round(targets[k] - bal[k]);
    if (diff === 0) continue;
    const common = {
      id: generateId(),
      date,
      createdAt: Date.now(),
      description: `Saldo Pembukaan (${REKENING_LABEL[k]})`,
      amount: Math.abs(diff),
      isAdjustment: true,
      isOpening: true,
    };
    out.push(
      diff > 0
        ? { ...common, type: "INCOME", account: k }
        : { ...common, type: "EXPENSE", expenseAccount: k, expenseCategory: "Saldo Pembukaan" },
    );
  }
  return out;
}

/** Total yang masuk ke sebuah rekening (uang masuk langsung + transfer masuk), tanpa penyesuaian. */
export function inflowTo(transactions: Transaction[], account: RekeningType): number {
  return transactions.reduce((sum, t) => {
    if (t.isAdjustment || t.supportId || t.dpUsed) return sum;
    if (t.type === "INCOME" && (t.account || "REK1") === account) return sum + t.amount;
    if (t.type === "TRANSFER" && t.toAccount === account && t.fromAccount !== account)
      return sum + t.amount;
    return sum;
  }, 0);
}

// ---------- Alokasi uang masuk ----------

export type Split = Record<"REK2" | "REK3" | "REK4", number>;

/** Porsi per rekening (dalam pecahan 0-1) dari pengaturan persen. */
export function accountShares(s: AllocationShares) {
  const rek2 = s.bahan + s.labour;
  const rek3 = s.ops + s.kontingensi + s.prive + s.expense;
  const rek4 = s.profit;
  const total = rek2 + rek3 + rek4 || 1;
  return { REK2: rek2 / total, REK3: rek3 / total, REK4: rek4 / total };
}

function roundSplit(raw: Split, amount: number): Split {
  const r = { REK2: Math.round(raw.REK2), REK3: Math.round(raw.REK3), REK4: Math.round(raw.REK4) };
  const diff = Math.round(amount) - (r.REK2 + r.REK3 + r.REK4);
  if (diff !== 0) {
    if (r.REK4 > 0) r.REK4 += diff;
    else if (r.REK3 > 0) r.REK3 += diff;
    else r.REK2 += diff;
  }
  return r;
}

// ---------- Kebijakan DP fokus HPP ----------

/** Porsi alokasi untuk satu proyek: porsi standar, ditimpa lock budget proyek bila ada.
 *  Selisih bahan + labour + kontingensi diambil dari (atau dikembalikan ke) porsi profit. */
/** Kebijakan sebelum Des 2026: dipakai proyek yang dibuat sebelum kebijakan baru diterapkan, sampai selesai. */
export const LEGACY_POLICY = {
  shares: { bahan: 40, labour: 13, ops: 2, kontingensi: 10, prive: 4, expense: 12, profit: 19 } as AllocationShares,
  dpLabourPct: 15,
  privePct: 10,
};

let POLICY_V2_FROM: number | undefined;
/** Dipanggil FinanceContext setiap kali pengaturan berubah. */
export function setPolicyV2From(ts: number | undefined) {
  POLICY_V2_FROM = ts;
}

/** Proyek lama: dibuat sebelum kebijakan Des 2026 diterapkan. */
export function isLegacyProject(
  project: { createdAt?: number; budgetLock?: object } | undefined,
  cutoff: number | undefined = POLICY_V2_FROM,
) {
  const moved = (project?.budgetLock as { policy?: string } | undefined)?.policy;
  if (moved === "V2" || moved === "V3") return false; // sudah dipindah ke kebijakan Des 2026
  return !!cutoff && !!project?.createdAt && project.createdAt < cutoff;
}

/**
 * Pindah proyek lama ke kebijakan Des 2026: bandingkan alokasi uang masuk yang sudah ditransfer
 * (BCA · Uang Masuk -> HPP / Operasional) dengan alokasi menurut kebijakan baru, lalu buat arahan transfer koreksi.
 */
export function buildPolicyMigrationTransfers(
  project: { id: string; name: string; totalValue: number; budgetLock?: { bahan: number; labour: number; kontingensi: number } },
  transactions: Transaction[],
  shares: AllocationShares,
  pol: DpPolicy,
  date: number,
): Transaction[] {
  const received = transactions.filter((t) => t.projectId === project.id && isRealIncome(t)).reduce((s, t) => s + t.amount, 0);
  if (received <= 0) return [];
  const target = computePolicyAllocation(received, shares, project.totalValue, 0, { ...pol, handedOver: false });
  const done = { REK2: 0, REK3: 0 };
  for (const t of transactions) {
    if (t.projectId !== project.id || t.type !== "TRANSFER" || t.voided) continue;
    if (t.fromAccount === "REK1" && (t.toAccount === "REK2" || t.toAccount === "REK3")) done[t.toAccount] += t.amount;
  }
  const d2 = target.REK2 - done.REK2;
  const d3 = target.REK3 - done.REK3;
  const amount = Math.round(Math.min(Math.abs(d2), Math.abs(d3)));
  if (amount <= 0 || Math.sign(d2) === Math.sign(d3)) return [];
  const [from, to] = d2 > 0 ? (["REK3", "REK2"] as const) : (["REK2", "REK3"] as const);
  return [
    {
      id: generateId(),
      date,
      createdAt: Date.now(),
      description: `Koreksi pindah ke kebijakan Des 2026 ${REKENING_LABEL[from]} → ${REKENING_LABEL[to]} - ${project.name}`,
      type: "TRANSFER",
      amount,
      fromAccount: from,
      toAccount: to,
      projectId: project.id,
      pending: true,
    },
  ];
}

/** Hak prive per proyek (% kontrak), mengikuti kebijakan yang berlaku untuk proyek itu. */
export function privePctFor(project: { createdAt?: number } | undefined, settings: { privePct?: number; policyV2From?: number }) {
  return isLegacyProject(project, settings.policyV2From) ? LEGACY_POLICY.privePct : settings.privePct ?? 10;
}

export function sharesFor(
  project: { createdAt?: number; budgetLock?: { bahan: number; labour: number; kontingensi: number } } | undefined,
  baseShares: AllocationShares,
): AllocationShares {
  const shares = isLegacyProject(project) ? LEGACY_POLICY.shares : baseShares;
  const l = project?.budgetLock;
  if (!l) return shares;
  const delta = l.bahan - shares.bahan + (l.labour - shares.labour) + (l.kontingensi - shares.kontingensi);
  return { ...shares, bahan: l.bahan, labour: l.labour, kontingensi: l.kontingensi, profit: Math.max(0, shares.profit - delta) };
}

/** Urutan alokasi yang berlaku untuk satu proyek: V1 lama, V2 Des 2026 awal, V3 seluruh HPP dari DP. */
export function policyOrderFor(
  project: { createdAt?: number; budgetLock?: object; policyRev?: "V3" } | undefined,
  settings: { policyV2From?: number; policyV3From?: number },
): "V1" | "V2" | "V3" {
  if (!settings.policyV2From || isLegacyProject(project, settings.policyV2From)) return "V1";
  const moved = (project?.budgetLock as { policy?: string } | undefined)?.policy;
  if (moved === "V3") return "V3";
  if (moved === "V2") return "V2";
  return project?.policyRev === "V3" ? "V3" : "V2";
}

/** Kebijakan Des 2026 (V2 atau V3): biaya tetap & kontingensi dari pelunasan, prive menunggu belanja HPP. */
export const isDes2026 = (order?: "V1" | "V2" | "V3") => order === "V2" || order === "V3";

export interface DpPolicy {
  dpPct: number; // total DP (semua DP) dalam % nilai kontrak
  dpLabourPct: number; // % dari total labour yang dibayar dari DP
  handedOver: boolean; // sudah serah terima -> profit boleh masuk Rek 4
  dpConsumed?: boolean; // DP sudah terpakai: pos tahap DP tidak diisi ulang, uang masuk setelah DP hanya mengisi pos pelunasan
  order?: "V1" | "V2" | "V3"; // V2 = kebijakan Des 2026 (biaya tetap & kontingensi dari pelunasan); V3 = seluruh HPP dari DP
}

export type PolicyKey =
  | "BAHAN"
  | "DP_LABOUR"
  | "PETTY"
  | "EXPENSE"
  | "PRIVE_DP"
  | "TAK_TERDUGA_DP"
  | "LABOUR_SISA"
  | "OPEX_SISA"
  | "PROFIT";
export interface PolicyBucket {
  key: PolicyKey;
  label: string;
  account: "REK2" | "REK3" | "REK4";
  amount: number; // target dalam rupiah untuk seluruh kontrak
  stage: "DP" | "PELUNASAN";
}

/**
 * Urutan isi (kumulatif per proyek):
 * DP: bahan -> DP labour -> petty cash -> dana expense -> prive DP -> dana tak terduga
 * Pelunasan: labour sisa -> sisa Rek 3 (tak terduga) -> profit (ditahan sampai serah terima).
 */
export function policyBuckets(contract: number, shares: AllocationShares, pol: DpPolicy): PolicyBucket[] {
  const total = shares.bahan + shares.labour + shares.ops + shares.kontingensi + shares.prive + shares.expense + shares.profit || 1;
  const f = (x: number) => (contract * x) / total;
  const bahan = f(shares.bahan);
  const labour = f(shares.labour);
  const rek3 = f(shares.ops + shares.kontingensi + shares.prive + shares.expense);
  const profit = f(shares.profit);
  const dpLabour = Math.min(labour, (labour * pol.dpLabourPct) / 100);
  if (pol.order === "V3") {
    // Seluruh HPP (bahan + labour) tersedia dari DP. DP 60% = bahan 43 + labour 10 + prive 7.
    // Pelunasan 40% = ops + biaya tetap + kontingensi + profit (Jan 2027: 2 + 13,5 + 5 + 19,5).
    return [
      { key: "BAHAN", label: "Bahan", account: "REK2", amount: bahan, stage: "DP" },
      { key: "DP_LABOUR", label: "Labour", account: "REK2", amount: labour, stage: "DP" },
      { key: "PRIVE_DP", label: "Prive", account: "REK3", amount: f(shares.prive), stage: "DP" },
      { key: "PETTY", label: "Ops / petty cash", account: "REK3", amount: f(shares.ops), stage: "PELUNASAN" },
      { key: "EXPENSE", label: "Biaya tetap", account: "REK3", amount: f(shares.expense), stage: "PELUNASAN" },
      { key: "OPEX_SISA", label: "Kontingensi (tak terduga)", account: "REK3", amount: f(shares.kontingensi), stage: "PELUNASAN" },
      { key: "PROFIT", label: "Profit", account: "REK4", amount: profit, stage: "PELUNASAN" },
    ];
  }
  if (pol.order === "V2") {
    // Diisi berurutan dari uang masuk kumulatif.
    // DP: bahan -> labour DP -> ops/petty -> prive. Pelunasan: labour sisa -> biaya tetap -> kontingensi -> profit.
    return [
      { key: "BAHAN", label: "Bahan", account: "REK2", amount: bahan, stage: "DP" },
      { key: "DP_LABOUR", label: "Labour DP", account: "REK2", amount: dpLabour, stage: "DP" },
      { key: "PETTY", label: "Ops / petty cash", account: "REK3", amount: f(shares.ops), stage: "DP" },
      { key: "PRIVE_DP", label: "Prive", account: "REK3", amount: f(shares.prive), stage: "DP" },
      { key: "LABOUR_SISA", label: "Labour pelunasan", account: "REK2", amount: labour - dpLabour, stage: "PELUNASAN" },
      { key: "EXPENSE", label: "Biaya tetap", account: "REK3", amount: f(shares.expense), stage: "PELUNASAN" },
      { key: "OPEX_SISA", label: "Kontingensi (tak terduga)", account: "REK3", amount: f(shares.kontingensi), stage: "PELUNASAN" },
      { key: "PROFIT", label: "Profit", account: "REK4", amount: profit, stage: "PELUNASAN" },
    ];
  }
  const dpTotal = (contract * pol.dpPct) / 100;
  let residual = Math.max(0, Math.min(rek3, dpTotal - bahan - dpLabour));
  const take = (x: number) => {
    const v = Math.min(residual, Math.max(0, x));
    residual -= v;
    return v;
  };
  const petty = take(f(shares.ops));
  const expense = take(f(shares.expense));
  const priveDp = take(f(shares.prive));
  const tak = take(f(shares.kontingensi));
  const fromDp = petty + expense + priveDp + tak;
  return [
    { key: "BAHAN", label: "Bahan", account: "REK2", amount: bahan, stage: "DP" },
    { key: "DP_LABOUR", label: "DP labour", account: "REK2", amount: dpLabour, stage: "DP" },
    { key: "PETTY", label: "Petty cash operasional", account: "REK3", amount: petty, stage: "DP" },
    { key: "EXPENSE", label: "Dana expense bulanan", account: "REK3", amount: expense, stage: "DP" },
    { key: "PRIVE_DP", label: "Prive di muka", account: "REK3", amount: priveDp, stage: "DP" },
    { key: "TAK_TERDUGA_DP", label: "Dana tak terduga", account: "REK3", amount: tak, stage: "DP" },
    { key: "LABOUR_SISA", label: "Labour sisa", account: "REK2", amount: labour - dpLabour, stage: "PELUNASAN" },
    { key: "OPEX_SISA", label: "Dana tak terduga sisa", account: "REK3", amount: rek3 - fromDp, stage: "PELUNASAN" },
    { key: "PROFIT", label: "Profit", account: "REK4", amount: profit, stage: "PELUNASAN" },
  ];
}

/** Isi tiap bucket dari total uang masuk kumulatif sebuah proyek. */
export function policyFill(contract: number, shares: AllocationShares, pol: DpPolicy, received: number) {
  const buckets = policyBuckets(contract, shares, pol);
  // DP sudah terpakai: uang masuk sebesar total tahap DP dianggap sudah habis dipakai, sisanya baru mengisi pos pelunasan.
  const dpStage = pol.dpConsumed ? buckets.filter((b) => b.stage === "DP").reduce((a, b) => a + b.amount, 0) : 0;
  const eff = Math.max(0, received - dpStage);
  let start = 0;
  return buckets.map((b) => {
    if (pol.dpConsumed && b.stage === "DP") return { ...b, filled: 0 };
    const filled = Math.max(0, Math.min(eff, start + b.amount) - start);
    start += b.amount;
    return { ...b, filled };
  });
}

/** Membagi uang masuk dengan kebijakan DP fokus HPP. Bagian profit sebelum serah terima tetap di Rek 1. */
export function computePolicyAllocation(
  amount: number,
  shares: AllocationShares,
  contract: number,
  alreadyReceived: number,
  pol: DpPolicy,
): Split {
  const before = policyFill(contract, shares, pol, Math.max(0, alreadyReceived));
  const after = policyFill(contract, shares, pol, Math.max(0, alreadyReceived) + amount);
  const out = { REK2: 0, REK3: 0, REK4: 0 };
  after.forEach((b, i) => {
    if (b.key === "PROFIT" && !pol.handedOver) return;
    out[b.account] += b.filled - before[i].filled;
  });
  // kelebihan di atas nilai kontrak (pekerjaan tambah): proporsional biasa
  const over = Math.max(0, alreadyReceived + amount - Math.max(alreadyReceived, contract));
  if (over > 0) {
    const p = accountShares(shares);
    out.REK2 += over * p.REK2;
    out.REK3 += over * p.REK3;
    out.REK4 += over * (pol.handedOver ? p.REK4 : 0);
  }
  const r = { REK2: Math.round(out.REK2), REK3: Math.round(out.REK3), REK4: Math.round(out.REK4) };
  if (pol.handedOver) {
    // tidak ada yang ditahan: selisih pembulatan dibereskan seperti alokasi biasa
    const diff = Math.round(amount) - (r.REK2 + r.REK3 + r.REK4);
    if (diff !== 0) {
      if (r.REK4 > 0) r.REK4 += diff;
      else if (r.REK3 > 0) r.REK3 += diff;
      else r.REK2 += diff;
    }
  }
  return r; // sebelum serah terima, bagian profit sengaja tidak dialokasikan (tetap di Rek 1)
}

/** Transfer pelepasan profit saat serah terima: selisih alokasi penuh dikurangi yang sudah ditransfer. */
export function buildPolicyReleaseTransfers(
  project: { id: string; name: string; totalValue: number; budgetLock?: { bahan: number; labour: number; kontingensi: number } },
  transactions: Transaction[],
  baseShares: AllocationShares,
  pol: DpPolicy,
  date: number,
): Transaction[] {
  const received = transactions
    .filter((t) => t.projectId === project.id && isRealIncome(t))
    .reduce((s, t) => s + t.amount, 0);
  if (received <= 0) return [];
  const shares = sharesFor(project, baseShares);
  const full = computePolicyAllocation(received, shares, project.totalValue, 0, { ...pol, handedOver: true });
  const done = { REK2: 0, REK3: 0, REK4: 0 };
  for (const t of transactions) {
    if (t.projectId !== project.id || t.type !== "TRANSFER" || t.voided || t.fromAccount !== "REK1") continue;
    if (t.toAccount === "REK2" || t.toAccount === "REK3" || t.toAccount === "REK4") done[t.toAccount] += t.amount;
  }
  const out: Transaction[] = [];
  (["REK2", "REK3", "REK4"] as const).forEach((k) => {
    const diff = full[k] - done[k];
    if (diff > 0)
      out.push({
        id: generateId(),
        date,
        createdAt: Date.now(),
        description: `Pelepasan saat serah terima ${REKENING_LABEL.REK1} → ${REKENING_LABEL[k]} - ${project.name}`,
        type: "TRANSFER",
        amount: diff,
        fromAccount: "REK1",
        toAccount: k,
        projectId: project.id,
        pending: true,
      });
  });
  return out;
}

// ---------- Kebijakan prive per proyek ----------

export interface ProjectPrive {
  total: number; // hak prive seluruh proyek (privePct x kontrak)
  dpTarget: number; // bagian dari DP
  dpAvailable: number; // bagian DP yang uangnya sudah masuk
  lunasTarget: number; // bagian dari profit pelunasan
  lunasAvailable: number; // terbuka setelah serah terima dan pelunasan masuk
  taken: number; // prive yang sudah dicatat untuk proyek ini
  remaining: number; // boleh diambil sekarang
}

/** Prive per proyek: privePct dari nilai kontrak; prive.share% dari DP, sisanya dari profit setelah serah terima. */
export function projectPrive(
  project: { id: string; totalValue: number },
  transactions: Transaction[],
  shares: AllocationShares,
  privePct: number,
  fill: (PolicyBucket & { filled: number })[] | undefined,
  handedOver: boolean,
): ProjectPrive {
  const contract = project.totalValue;
  const total = (contract * Math.max(0, privePct)) / 100;
  const dpBucket = fill?.find((b) => b.key === "PRIVE_DP");
  const dpTarget = Math.min(total, dpBucket?.amount ?? 0);
  const dpAvailable = Math.min(dpTarget, dpBucket?.filled ?? 0);
  const lunasTarget = Math.max(0, total - dpTarget);
  const profitBucket = fill?.find((b) => b.key === "PROFIT");
  const profitShare = profitBucket && profitBucket.amount > 0 ? profitBucket.filled / profitBucket.amount : 0;
  const lunasAvailable = handedOver ? lunasTarget * profitShare : 0;
  const taken = transactions
    .filter((t) => t.projectId === project.id && isRealExpense(t) && !t.voided && isPriveCategory(t.expenseCategory))
    .reduce((a, t) => a + t.amount, 0);
  return {
    total,
    dpTarget,
    dpAvailable,
    lunasTarget,
    lunasAvailable,
    taken,
    remaining: Math.max(0, dpAvailable + lunasAvailable - taken),
  };
}

/** Batas pencairan prive per periode: penuh saat omset periode >= ambang, selain itu dibatasi. */
export function priveLimit(omset: number, settings: { privePct: number; priveReducedPct: number; priveFullOmset: number }) {
  const full = omset >= settings.priveFullOmset;
  const pct = full ? settings.privePct : Math.min(settings.privePct, settings.priveReducedPct);
  return { full, pct, limit: Math.round((Math.max(0, omset) * pct) / 100) };
}

/**
 * Membagi satu uang masuk ke Rek 2/3/4.
 * - Proyek biasa: BAHAN DULU. Uang masuk (dihitung kumulatif per proyek) mengisi
 *   seluruh kebutuhan bahan di Rek 2 lebih dulu. Setelah bahan aman, sisanya
 *   dibagi ke labour (Rek 2), operasional (Rek 3) dan profit (Rek 4) sesuai porsi.
 *   Total akhir per proyek tetap sama dengan porsi SOP (mis. 53 / 27 / 20).
 * - Utang project (debtNeed diisi): WATERFALL -> Rek 2 diisi dulu sampai kebutuhan
 *   proyek tertutup (labour, pengembalian talangan, sisa bahan), sisanya baru
 *   dibagi ke Rek 3 & Rek 4 dengan perbandingan porsinya.
 */
export function computeAllocation(
  amount: number,
  shares: AllocationShares,
  opts: { contract?: number; alreadyReceived?: number; debtNeed?: number; policy?: DpPolicy } = {},
): Split {
  if (amount <= 0) return { REK2: 0, REK3: 0, REK4: 0 };
  const p = accountShares(shares);

  if (opts.policy && opts.debtNeed === undefined && (opts.contract || 0) > 0) {
    return computePolicyAllocation(amount, shares, opts.contract || 0, opts.alreadyReceived || 0, opts.policy);
  }

  if (opts.debtNeed !== undefined) {
    const toRek2 = Math.min(amount, Math.max(0, opts.debtNeed));
    const rest = amount - toRek2;
    const r34 = p.REK3 + p.REK4 || 1;
    return roundSplit({ REK2: toRek2, REK3: (rest * p.REK3) / r34, REK4: (rest * p.REK4) / r34 }, amount);
  }

  const contract = opts.contract || 0;
  if (contract <= 0) {
    // Tanpa nilai kontrak: bagi proporsional biasa
    return roundSplit({ REK2: amount * p.REK2, REK3: amount * p.REK3, REK4: amount * p.REK4 }, amount);
  }

  const total = shares.bahan + shares.labour + shares.ops + shares.kontingensi + shares.prive + shares.expense + shares.profit || 1;
  const materialEnd = (contract * shares.bahan) / total; // batas tahap "bahan dulu"
  const restTotal = total - shares.bahan || 1;
  const fLabour = shares.labour / restTotal;
  const fRek3 = (shares.ops + shares.kontingensi + shares.prive + shares.expense) / restTotal;
  const fRek4 = shares.profit / restTotal;

  const start = Math.max(0, opts.alreadyReceived || 0);
  const end = start + amount;
  const out = { REK2: 0, REK3: 0, REK4: 0 };

  // Tahap 1: isi kebutuhan bahan
  const s1 = Math.max(0, Math.min(end, materialEnd) - Math.min(start, materialEnd));
  out.REK2 += s1;
  // Tahap 2: sisa kontrak dibagi labour / operasional / profit
  const s2 = Math.max(0, Math.min(end, contract) - Math.max(start, materialEnd));
  out.REK2 += s2 * fLabour;
  out.REK3 += s2 * fRek3;
  out.REK4 += s2 * fRek4;
  // Kelebihan di atas kontrak (pekerjaan tambah): proporsional biasa
  const over = Math.max(0, end - Math.max(start, contract));
  out.REK2 += over * p.REK2;
  out.REK3 += over * p.REK3;
  out.REK4 += over * p.REK4;

  return roundSplit(out, amount);
}

/** Membuat transaksi TRANSFER Rek 1 -> Rek 2/3/4 untuk satu uang masuk. */
export function buildAllocationTransfers(
  income: Transaction,
  split: Split,
  projectName?: string,
  pending = false,
): Transaction[] {
  const from = income.account || "REK1";
  return (Object.keys(split) as ("REK2" | "REK3" | "REK4")[])
    .filter((k) => split[k] > 0 && k !== from)
    .map((k) => ({
      id: generateId(),
      date: income.date,
      createdAt: Date.now(),
      description: `Alokasi ${REKENING_LABEL[from as RekeningType] ?? from} → ${REKENING_LABEL[k]}${projectName ? ` - ${projectName}` : ""}`,
      type: "TRANSFER" as const,
      amount: split[k],
      fromAccount: from,
      toAccount: k,
      projectId: income.projectId,
      parentId: income.id,
      pending: pending || undefined,
    }));
}

// ---------- Proyek ----------

export interface ProjectSummary {
  received: number; // total uang klien yang sudah masuk
  outstanding: number; // sisa tagihan (nilai kontrak - diterima)
  hpp: number; // biaya bahan + tukang
  otherCost: number; // biaya lain yang ditautkan ke proyek
  totalCost: number;
  recognized: boolean; // pendapatan sudah diakui (sudah serah terima)
  revenue: number; // pendapatan diakui (0 jika belum serah terima)
  profit: number; // laba proyek diakui
  margin: number; // % dari nilai kontrak
  estimatedProfit: number; // estimasi laba (nilai kontrak - biaya sejauh ini)
}

export function summarizeProject(project: Project, transactions: Transaction[]): ProjectSummary {
  const tx = transactions.filter((t) => t.projectId === project.id);
  const received = tx.filter(isRealIncome).reduce((s, t) => s + t.amount, 0);
  const hpp = tx.filter(isHpp).reduce((s, t) => s + t.amount, 0);
  // Prive/dividen yang ditautkan ke proyek (untuk mengecek hak prive) bukan biaya proyek.
  const totalCost = tx.filter((t) => isRealExpense(t) && !isOwnerWithdrawal(t)).reduce((s, t) => s + t.amount, 0);
  const recognized = project.status === "COMPLETED";
  const revenue = recognized ? project.totalValue : 0;
  const estimatedProfit = project.totalValue - totalCost;
  return {
    received,
    outstanding: Math.max(0, project.totalValue - received),
    hpp,
    otherCost: totalCost - hpp,
    totalCost,
    recognized,
    revenue,
    profit: recognized ? revenue - totalCost : 0,
    margin: project.totalValue > 0 ? (estimatedProfit / project.totalValue) * 100 : 0,
    estimatedProfit,
  };
}

// ---------- Laporan laba rugi & posisi keuangan ----------

/** Pengambilan pemilik (prive, dividen) bukan beban usaha. */
export const isOwnerWithdrawal = (t: Transaction) => isOwnerCategory(t.expenseCategory);

/** Cadangan pajak: dana yang disisihkan, dipisah dari beban usaha (sama seperti kontrol anggaran). */
export const isTaxReserve = (t: Transaction) => isReserveCategory(t.expenseCategory);

export interface ProfitLoss {
  revenue: number; // pendapatan diakui di periode: proyek serah terima + Fee Design
  projectRevenue: number; // nilai kontrak proyek yang serah terima di periode
  feeDesign: number; // Fee Design yang diterima di periode (diakui saat diterima)
  projectCost: number; // seluruh biaya proyek-proyek tsb (kapan pun dikeluarkan)
  grossProfit: number;
  opex: number; // biaya non-proyek di periode (tanpa prive/dividen dan cadangan pajak)
  netProfit: number;
  ownerDraw: number; // prive & pengambilan profit oleh pemilik di periode
  taxReserve: number; // cadangan pajak yang disisihkan di periode (bukan beban)
  retained: number; // laba bersih - pengambilan pemilik - cadangan pajak
  completedCount: number;
}

export function computeProfitLoss(
  projects: Project[],
  allTransactions: Transaction[],
  inPeriod: (ts: number) => boolean,
): ProfitLoss {
  const completed = projects.filter(
    (p) => p.status === "COMPLETED" && p.completedAt && inPeriod(p.completedAt),
  );
  const ids = new Set(completed.map((p) => p.id));
  const projectRevenue = completed.reduce((s, p) => s + p.totalValue, 0);
  const feeDesign = allTransactions.filter((t) => isFeeDesign(t) && inPeriod(t.date)).reduce((s, t) => s + t.amount, 0);
  const revenue = projectRevenue + feeDesign;
  const projectCost = allTransactions
    .filter((t) => isRealExpense(t) && !isTaxReserve(t) && !isOwnerWithdrawal(t) && t.projectId && ids.has(t.projectId))
    .reduce((s, t) => s + t.amount, 0);
  // Biaya non-proyek. Prive & dividen adalah pengambilan pemilik, dan cadangan pajak adalah dana
  // yang disisihkan; keduanya bukan beban usaha.
  const periodExp = allTransactions.filter((t) => isRealExpense(t) && !t.projectId && inPeriod(t.date));
  const opex = periodExp
    .filter((t) => !isOwnerWithdrawal(t) && !isTaxReserve(t))
    .reduce((s, t) => s + t.amount, 0);
  const taxReserve = allTransactions
    .filter((t) => isRealExpense(t) && isTaxReserve(t) && inPeriod(t.date))
    .reduce((s, t) => s + t.amount, 0);
  const ownerDraw = allTransactions
    .filter((t) => isRealExpense(t) && isOwnerWithdrawal(t) && inPeriod(t.date))
    .reduce((s, t) => s + t.amount, 0);
  const grossProfit = revenue - projectCost;
  return {
    revenue,
    projectRevenue,
    feeDesign,
    projectCost,
    grossProfit,
    opex,
    netProfit: grossProfit - opex,
    ownerDraw,
    taxReserve,
    retained: grossProfit - opex - ownerDraw - taxReserve,
    completedCount: completed.length,
  };
}

export interface BalanceSheet {
  cash: number; // total saldo 4 rekening
  receivables: number; // piutang: proyek sudah serah terima tapi belum lunas
  wip: number; // biaya proyek berjalan (proyek dalam pengerjaan)
  customerAdvances: number; // uang muka pelanggan (uang klien untuk proyek belum serah terima)
}

export function computeBalanceSheet(projects: Project[], transactions: Transaction[]): BalanceSheet {
  const bal = computeBalances(transactions);
  let receivables = 0;
  let wip = 0;
  let customerAdvances = 0;
  for (const p of projects) {
    const s = summarizeProject(p, transactions);
    if (p.status === "COMPLETED") receivables += s.outstanding;
    else {
      wip += s.totalCost;
      customerAdvances += s.received;
    }
  }
  return {
    cash: ACCOUNTS.reduce((s, k) => s + bal[k], 0),
    receivables,
    wip,
    customerAdvances,
  };
}

// ---------- Migrasi data versi lama ----------

/**
 * Versi lama mencatat setiap uang masuk penuh di Rek 1 DAN sekaligus memecahnya
 * ke Rek 2-4 (dihitung dua kali). Versi baru: uang masuk ke Rek 1, lalu dipindah
 * ke Rek 2-4 lewat transaksi TRANSFER.
 */
export function migrateTransactions(old: Transaction[]): Transaction[] {
  const out: Transaction[] = [];
  for (const t of old) {
    if (t.type !== "INCOME" || (t.account && !t.splits)) {
      out.push(t);
      continue;
    }
    const splits = t.splits || { rek2: 0, rek3: 0, rek4: 0 };
    const target: RekeningType | null =
      splits.rek2 > 0 ? "REK2" : splits.rek3 > 0 ? "REK3" : splits.rek4 > 0 ? "REK4" : null;
    const isAdj = t.isAdjustment || t.description.includes("Penyesuaian Saldo");
    const { splits: _drop, ...rest } = t;

    if (t.supportId || isAdj) {
      // Talangan & penyesuaian: masuk langsung ke rekening tujuannya, tidak lewat Rek 1
      out.push({
        ...rest,
        account: target || "REK1",
        isAdjustment: isAdj || undefined,
        incomeType: isAdj ? undefined : t.incomeType,
      });
      continue;
    }
    const income: Transaction = {
      ...rest,
      account: "REK1",
      incomeType:
        t.incomeType === "DP_60" ? "DP" : t.incomeType === "PELUNASAN_40" ? "PELUNASAN" : t.incomeType,
    };
    out.push(income);
    out.push(
      ...buildAllocationTransfers(income, {
        REK2: splits.rek2,
        REK3: splits.rek3,
        REK4: splits.rek4,
      }),
    );
  }
  return out;
}

export function needsMigration(transactions: Transaction[]): boolean {
  return transactions.some((t) => t.type === "INCOME" && (!!t.splits || !t.account));
}

// ---------- Talangan ----------

export function outstandingSupportFor(supports: ProjectSupport[], projectId: string) {
  return supports.filter((s) => s.toProjectId === projectId && s.status === "OUTSTANDING");
}

// ---------- Strategi Utang Project ----------

const isMaterialCost = (t: Transaction) =>
  t.type === "EXPENSE" && !t.supportId && !t.isAdjustment && isMaterialCategory(t.expenseCategory);
const isLabourCost = (t: Transaction) =>
  t.type === "EXPENSE" && !t.supportId && !t.isAdjustment && isLabourCategory(t.expenseCategory);

/**
 * "Dana HPP proyek": uang yang saat ini masih dipegang untuk bahan & labour
 * sebuah proyek. = alokasi ke Rek 2 + talangan diterima + dana pemulihan
 * - biaya HPP - talangan yang diberikan/dikembalikan (+ koreksi manual).
 */
export function projectFund(project: Project, transactions: Transaction[]): number {
  let f = project.fundAdjustment || 0;
  for (const t of transactions) {
    if (t.projectId !== project.id || t.isAdjustment) continue;
    if (t.type === "TRANSFER") {
      if (t.toAccount === "REK2" && t.fromAccount !== "REK2") f += t.amount;
      if (t.fromAccount === "REK2" && t.toAccount !== "REK2") f -= t.amount;
    } else if (t.supportId) {
      f += t.type === "INCOME" ? t.amount : -t.amount;
    } else if (t.type === "EXPENSE" && isHppCategory(t.expenseCategory)) {
      f -= t.amount;
    }
  }
  return f;
}

/**
 * Kebijakan Des 2026: saat serah terima, sisa dana bahan (jatah bahan yang sudah masuk dikurangi belanja bahan)
 * dipindah dari Rekening HPP ke BCA · Operasional sebagai kolam kontingensi bersama.
 * Dibatasi dana HPP proyek yang masih ada, supaya uang labour pelunasan tidak ikut terpindah.
 */
export function buildBahanSurplusTransfer(
  project: Project,
  transactions: Transaction[],
  baseShares: AllocationShares,
  pol: DpPolicy,
  date: number,
): Transaction[] {
  if (!isDes2026(pol.order)) return [];
  const received = transactions.filter((t) => t.projectId === project.id && isRealIncome(t)).reduce((s, t) => s + t.amount, 0);
  const fill = policyFill(project.totalValue, sharesFor(project, baseShares), pol, received);
  const bahanIn = fill.find((b) => b.key === "BAHAN")?.filled ?? 0;
  const spent = transactions.filter((t) => t.projectId === project.id && isMaterialCost(t) && !t.voided).reduce((s, t) => s + t.amount, 0);
  const fill2 = fill.filter((b) => b.account === "REK2" && b.key !== "BAHAN");
  const labourHeld = fill2.reduce((s, b) => s + b.filled, 0) -
    transactions.filter((t) => t.projectId === project.id && isLabourCost(t) && !t.voided).reduce((s, t) => s + t.amount, 0);
  const fund = projectFund(project, transactions);
  const amount = Math.round(Math.min(bahanIn - spent, fund - Math.max(0, labourHeld)));
  if (amount <= 0) return [];
  return [
    {
      id: generateId(),
      date,
      createdAt: Date.now(),
      description: `Sisa bahan ke kolam kontingensi ${REKENING_LABEL.REK2} → ${REKENING_LABEL.REK3} - ${project.name}`,
      type: "TRANSFER",
      amount,
      fromAccount: "REK2",
      toAccount: "REK3",
      projectId: project.id,
      pending: true,
    },
  ];
}

export interface DebtAnalysis {
  project: Project;
  contract: number;
  received: number; // uang klien yang sudah masuk
  outstanding: number; // sisa tagihan (pelunasan yang akan datang)
  estMaterial: number;
  estLabour: number;
  spentMaterial: number;
  spentLabour: number;
  remMaterial: number; // bahan yang masih harus dibeli
  remLabour: number; // labour yang masih harus dibayar
  talanganIn: number; // talangan diterima & belum dikembalikan
  talanganOut: number; // talangan diberikan ke proyek lain & belum kembali
  fund: number; // dana HPP proyek yang masih ada
  need: number; // total uang yang masih dibutuhkan (termasuk kembalikan talangan)
  coverage: number; // sisa tagihan - kebutuhan (>= 0 aman)
  hole: number; // kekurangan yang TIDAK bisa ditutup pelunasan
  materialGap: number; // bahan yang saat ini belum ada dananya
  fromRecovery: number; // bagian bahan yang sebaiknya didanai Dana Pemulihan (Rek 4)
  safeTalangan: number; // talangan antarproyek yang aman (bisa kembali dari pelunasan)
  settlementToRek2: number; // simulasi: pelunasan yang masuk Rek 2
  settlementToRek34: number; // simulasi: sisa pelunasan untuk Rek 3 & Rek 4
}

export function analyzeProject(
  project: Project,
  transactions: Transaction[],
  supports: ProjectSupport[],
  baseShares: AllocationShares,
  /** Talangan yang dikembalikan dari pelunasan ini (dipilih manual). Kosong = semua talangan yang masih berjalan. */
  returnTalangan?: number,
): DebtAnalysis {
  const shares = sharesFor(project, baseShares);
  const tx = transactions.filter((t) => t.projectId === project.id);
  const contract = project.totalValue;
  const received = tx.filter(isRealIncome).reduce((s, t) => s + t.amount, 0);
  const outstanding = Math.max(0, contract - received);
  const estMaterial = project.estMaterial ?? Math.round((contract * shares.bahan) / 100);
  const estLabour = project.estLabour ?? Math.round((contract * shares.labour) / 100);
  const spentMaterial = tx.filter(isMaterialCost).reduce((s, t) => s + t.amount, 0);
  const spentLabour = tx.filter(isLabourCost).reduce((s, t) => s + t.amount, 0);
  const remMaterial = Math.max(0, estMaterial - spentMaterial);
  const remLabour = Math.max(0, estLabour - spentLabour);
  const talanganIn = supports
    .filter((s) => s.toProjectId === project.id && s.status === "OUTSTANDING")
    .reduce((s, x) => s + x.amount, 0);
  const talanganOut = supports
    .filter((s) => s.fromProjectId === project.id && s.status === "OUTSTANDING")
    .reduce((s, x) => s + x.amount, 0);
  const fund = projectFund(project, transactions);
  const need = Math.max(0, remMaterial + remLabour + (returnTalangan ?? talanganIn) - talanganOut - fund);
  const coverage = outstanding - need;
  const hole = Math.max(0, -coverage);
  const materialGap = Math.max(0, remMaterial - Math.max(0, fund));
  const fromRecovery = Math.min(materialGap, hole);
  const safeTalangan = Math.max(0, materialGap - fromRecovery);
  const settlementToRek2 = Math.min(outstanding, need);
  return {
    project,
    contract,
    received,
    outstanding,
    estMaterial,
    estLabour,
    spentMaterial,
    spentLabour,
    remMaterial,
    remLabour,
    talanganIn,
    talanganOut,
    fund,
    need,
    coverage,
    hole,
    materialGap,
    fromRecovery,
    safeTalangan,
    settlementToRek2,
    settlementToRek34: Math.max(0, outstanding - settlementToRek2),
  };
}

export interface DebtSummary {
  projects: DebtAnalysis[];
  totalHole: number;
  totalMaterialGap: number;
  totalTalanganIn: number;
  totalOutstanding: number;
}

export function summarizeDebt(
  projects: Project[],
  transactions: Transaction[],
  supports: ProjectSupport[],
  shares: AllocationShares,
): DebtSummary {
  const list = projects
    .filter((p) => p.isDebtProject && !p.archived)
    .map((p) => analyzeProject(p, transactions, supports, shares));
  return {
    projects: list,
    totalHole: list.reduce((s, a) => s + a.hole, 0),
    totalMaterialGap: list.reduce((s, a) => s + a.materialGap, 0),
    totalTalanganIn: list.reduce((s, a) => s + a.talanganIn, 0),
    totalOutstanding: list.reduce((s, a) => s + a.outstanding, 0),
  };
}

// ---------- Target pasar ----------

export interface MarketTarget {
  fixedNeed: number; // expense + operasional kantor per bulan
  coverPct: number; // porsi omset yang menutup biaya tetap (expense + ops)
  baseTarget: number; // titik impas: omset untuk menutup biaya tetap
  monthlyRecovery: number; // cicilan lubang utang project per bulan
  recoveryTarget: number; // tambahan omset untuk cicilan itu (dari porsi profit)
  minimumTarget: number; // impas + cicilan lubang
  capacityTarget: number; // target periode dari kapasitas slot & hari kerja
  capacitySlots: number;
  revenueTarget: number; // target omzet bulanan dari pengaturan (0 = tidak diatur)
  totalTarget: number; // target yang dikejar = target omzet pengaturan, atau target kapasitas bila belum diatur
  belowMinimum: boolean; // kapasitas periode ini di bawah kebutuhan minimum
  avgProjectValue: number;
  projectsNeeded: number;
}

export function computeMarketTarget(
  settings: FinanceSettings,
  totalHole: number,
  projects: Project[],
  capacity: { slots: number; target: number },
): MarketTarget {
  const s = settings.shares;
  const fixedNeed = settings.monthlyExpense + settings.monthlyOffice;
  const coverPct = (s.expense + s.ops) / 100;
  const baseTarget = coverPct > 0 ? fixedNeed / coverPct : 0;
  const monthlyRecovery = settings.recoveryMonths > 0 ? totalHole / settings.recoveryMonths : 0;
  const recoveryTarget = s.profit > 0 ? monthlyRecovery / (s.profit / 100) : 0;
  const minimumTarget = baseTarget + recoveryTarget;
  const real = projects.filter((p) => !p.archived && p.totalValue > 0);
  const autoAvg = real.length ? real.reduce((x, p) => x + p.totalValue, 0) / real.length : 0;
  const avgProjectValue = settings.avgProjectValue || autoAvg || settings.slotValue;
  const revenueTarget = Math.max(0, settings.monthlyRevenueTarget || 0);
  const totalTarget = revenueTarget > 0 ? revenueTarget : capacity.target;
  return {
    fixedNeed,
    coverPct,
    baseTarget,
    monthlyRecovery,
    recoveryTarget,
    minimumTarget,
    capacityTarget: capacity.target,
    capacitySlots: capacity.slots,
    revenueTarget,
    totalTarget,
    belowMinimum: totalTarget < minimumTarget,
    avgProjectValue,
    projectsNeeded: avgProjectValue > 0 ? Math.ceil(totalTarget / avgProjectValue) : 0,
  };
}

/**
 * Minus BCA · Operasional berarti biaya operasional sudah dibayar memakai uang DP yang masih tertahan di Rek HPP.
 * Minus itu dibagi ke proyek berjalan sebanding dana HPP-nya (hanya yang dananya positif), supaya
 * sisa dana proyek = dana DP dikurangi semua pengeluaran.
 */
export function rek3DeficitShares(projects: Project[], transactions: Transaction[], rek3Balance: number): Map<string, number> {
  const out = new Map<string, number>();
  const deficit = Math.max(0, Math.round(-rek3Balance));
  if (deficit <= 0) return out;
  const funds = projects
    .filter((p) => !p.archived && p.status === "ONGOING")
    .map((p) => ({ id: p.id, fund: Math.max(0, projectFund(p, transactions)) }))
    .filter((x) => x.fund > 0);
  const total = funds.reduce((a, x) => a + x.fund, 0);
  if (total <= 0) return out;
  const take = Math.min(deficit, total);
  let left = Math.round(take);
  funds.forEach((x, i) => {
    const part = i === funds.length - 1 ? left : Math.min(left, Math.round((take * x.fund) / total));
    left -= part;
    if (part > 0) out.set(x.id, part);
  });
  return out;
}


// ---------- Laba rugi per bulan terhadap target omzet ----------

export interface MonthlyPL {
  key: string; // "2026-12"
  label: string; // "Des 2026"
  pl: ProfitLoss;
  target: number; // target omzet bulan itu
  achievedPct: number; // omzet diakui / target
  gap: number; // target - omzet (positif = kurang)
  costPct: number; // (HPP + biaya operasional) / omzet, dalam persen
  targetProfit: number; // laba bersih yang dituju bila biaya sesuai target
}

/** Laba rugi satu periode dibandingkan dengan target omzet dan target biaya dari pengaturan. */
export function withTarget(
  key: string,
  label: string,
  pl: ProfitLoss,
  settings: Pick<FinanceSettings, "monthlyRevenueTarget" | "targetCostPct">,
  months = 1,
): MonthlyPL {
  const target = Math.max(0, settings.monthlyRevenueTarget || 0) * months;
  return {
    key,
    label,
    pl,
    target,
    achievedPct: target > 0 ? (pl.revenue / target) * 100 : 0,
    gap: target - pl.revenue,
    costPct: pl.revenue > 0 ? ((pl.projectCost + pl.opex) / pl.revenue) * 100 : 0,
    targetProfit: Math.round((target * (100 - (settings.targetCostPct ?? 77))) / 100),
  };
}
