// Rencana otomatis proyek & rekapitulasi periode cut-off.
import {
  DURATIONS,
  FinanceSettings,
  PaymentScheme,
  PlannedPayment,
  Project,
  ProjectCategory,
  ProjectPlan,
  Transaction,
} from "./types";
import { DpPolicy, LEGACY_POLICY, isHpp, isLegacyProject, isOwnerWithdrawal, isRealExpense, isRealIncome, isTaxReserve, policyFill, privePctFor, projectPrive, sharesFor } from "./finance";
import {
  addWorkdays,
  atNoon,
  inPeriod,
  nextWorkday,
  periodCapacity,
  PeriodInfo,
  periodOfTs,
  shiftPeriod,
} from "./calendar";
import { isHppCategory } from "./categories";

// ---------- Rencana proyek ----------

export const SCHEME_PCTS: Record<PaymentScheme, { label: PlannedPayment["label"]; pct: number }[]> = {
  "60_40": [
    { label: "DP", pct: 60 },
    { label: "Pelunasan", pct: 40 },
  ],
  "30_30_40": [
    { label: "DP", pct: 30 },
    { label: "DP 2", pct: 30 },
    { label: "Pelunasan", pct: 40 },
  ],
  // skema lama (hanya untuk proyek yang sudah ada)
  "50_50": [
    { label: "DP", pct: 50 },
    { label: "Pelunasan", pct: 50 },
  ],
  "30_40_30": [
    { label: "DP", pct: 30 },
    { label: "Termin 2", pct: 40 },
    { label: "Pelunasan", pct: 30 },
  ],
};

export const dpPct = (scheme: PaymentScheme) => SCHEME_PCTS[scheme][0].pct;

/** Total semua DP (DP + DP 2 / termin sebelum pelunasan) dalam % nilai kontrak. */
export const dpTotalPct = (scheme: PaymentScheme) =>
  SCHEME_PCTS[scheme].filter((x) => x.label !== "Pelunasan").reduce((s, x) => s + x.pct, 0);

/** Kebijakan DP fokus HPP hanya untuk proyek yang ditandai saat dibuat (bukan utang project). */
export function policyFor(
  project: Pick<Project, "allocPolicy" | "paymentScheme" | "status" | "isDebtProject"> & { createdAt?: number; budgetLock?: object },
  settings: FinanceSettings,
  scheme: PaymentScheme | undefined = project.paymentScheme,
  forceOn = false,
): DpPolicy | undefined {
  if (!forceOn && project.allocPolicy !== "DP_HPP") return undefined;
  if (project.isDebtProject || !scheme) return undefined;
  const legacy = isLegacyProject(project, settings.policyV2From);
  const v2 = !!settings.policyV2From && !legacy;
  return {
    dpPct: dpTotalPct(scheme),
    dpLabourPct: legacy ? LEGACY_POLICY.dpLabourPct : settings.dpLabourPct ?? 15,
    handedOver: project.status === "COMPLETED",
    order: v2 ? "V2" : "V1",
  };
}

/**
 * Menyusun rencana dari tanggal DP:
 * kick off = hari kerja DP -> produksi mulai H+1 -> instalasi -> serah terima.
 * DP 2 (pola 30/30/40) jatuh tempo saat produksi mulai, pelunasan saat serah terima.
 */
export function buildPlan(
  category: ProjectCategory,
  scheme: PaymentScheme,
  contract: number,
  dpTs: number,
  handoverOverride?: number,
): ProjectPlan {
  const d = DURATIONS[category];
  const kickoff = nextWorkday(atNoon(dpTs));
  const productionStart = addWorkdays(kickoff, 1);
  const productionEnd = addWorkdays(productionStart, d.produksi - 1);
  const installEnd = addWorkdays(productionEnd, d.instalasi);
  const autoHandover = addWorkdays(installEnd, 1);
  const handover = handoverOverride ? atNoon(handoverOverride) : autoHandover;
  const payments = SCHEME_PCTS[scheme].map((x) => ({
    label: x.label,
    pct: x.pct,
    amount: Math.round((contract * x.pct) / 100),
    due:
      x.label === "DP"
        ? atNoon(dpTs).getTime()
        : x.label === "DP 2" || x.label === "Termin 2"
          ? productionStart.getTime()
          : handover.getTime(),
  }));
  return {
    dpDate: atNoon(dpTs).getTime(),
    productionStart: productionStart.getTime(),
    productionEnd: productionEnd.getTime(),
    installEnd: installEnd.getTime(),
    handover: handover.getTime(),
    payments,
    handoverManual: !!handoverOverride,
  };
}

export interface PaymentStatus extends PlannedPayment {
  paid: number;
  remaining: number;
  state: "LUNAS" | "SEBAGIAN" | "BELUM";
  overdue: boolean;
}

export interface PlanStatus {
  payments: PaymentStatus[];
  next?: PaymentStatus;
  received: number;
  harvest: PeriodInfo; // periode panen (serah terima & pelunasan)
  dpPeriod: PeriodInfo;
  rollsOver: boolean; // panen di periode setelah periode DP
  handoverLate: boolean; // rencana serah terima sudah lewat tapi belum serah terima
}

export function planStatus(project: Project, transactions: Transaction[], today = Date.now()): PlanStatus | undefined {
  const plan = project.plan;
  if (!plan) return undefined;
  const received = transactions
    .filter((t) => t.projectId === project.id && isRealIncome(t))
    .reduce((s, t) => s + t.amount, 0);
  const todayD = atNoon(today).getTime();
  let before = 0;
  const payments: PaymentStatus[] = plan.payments.map((p) => {
    const paid = Math.max(0, Math.min(p.amount, received - before));
    before += p.amount;
    const remaining = p.amount - paid;
    return {
      ...p,
      paid,
      remaining,
      state: remaining <= 0 ? "LUNAS" : paid > 0 ? "SEBAGIAN" : "BELUM",
      overdue: remaining > 0 && p.due < todayD,
    };
  });
  const harvest = periodOfTs(plan.handover);
  const dpPeriod = periodOfTs(plan.dpDate);
  return {
    payments,
    next: payments.find((p) => p.remaining > 0),
    received,
    harvest,
    dpPeriod,
    rollsOver: harvest.key !== dpPeriod.key,
    handoverLate: project.status === "ONGOING" && plan.handover < todayD,
  };
}

// ---------- Rekap periode ----------

export { isOwnerWithdrawal };

// Estimasi HPP proyek: mengikuti lock budget khusus proyek bila ada, selain itu porsi standar
const HPP_EST_PCT = (s: FinanceSettings, p?: { createdAt?: number; budgetLock?: { bahan: number; labour: number; kontingensi: number } }) =>
  ((p?.budgetLock?.bahan ?? sharesFor(p, s.shares).bahan) + (p?.budgetLock?.labour ?? sharesFor(p, s.shares).labour)) / 100;

function projectCost(projectId: string, transactions: Transaction[]) {
  return transactions
    .filter((t) => t.projectId === projectId && isRealExpense(t) && !isTaxReserve(t) && !isOwnerWithdrawal(t))
    .reduce((s, t) => s + t.amount, 0);
}

function firstIncomeTs(projectId: string, transactions: Transaction[]) {
  const t = transactions
    .filter((x) => x.projectId === projectId && isRealIncome(x))
    .reduce<number | undefined>((m, x) => (m === undefined || x.date < m ? x.date : m), undefined);
  return t;
}

export interface PeriodRecap {
  period: PeriodInfo;
  target: number;
  slotsCapacity: number;
  // Kas
  cashIn: number;
  cashOut: { hpp: number; opex: number; owner: number; other: number; total: number };
  netCash: number;
  // Marketing
  deals: { project: Project; contract: number; slots: number }[];
  dealValue: number;
  dealSlots: number;
  // Produksi / serah terima
  handovers: { project: Project; revenue: number; cost: number; profit: number }[];
  handoverSlots: number;
  // Laba
  revenue: number;
  projectCost: number;
  grossProfit: number;
  opex: number;
  netProfit: number;
  ownerDraw: number;
  taxReserve: number; // cadangan pajak disisihkan di periode (bukan beban)
  retained: number;
  // Rencana (untuk periode yang belum selesai)
  plannedIn: { project: Project; label: string; amount: number; due: number; overdue: boolean }[];
  plannedInTotal: number;
  plannedHandovers: { project: Project; due: number; estProfit: number }[];
  estProfit: number;
  closed: boolean;
}

export function computePeriodRecap(
  period: PeriodInfo,
  projects: Project[],
  transactions: Transaction[],
  settings: FinanceSettings,
  today = Date.now(),
): PeriodRecap {
  const tx = transactions.filter((t) => inPeriod(period, t.date));
  const cap = periodCapacity(period, settings);
  const slot = settings.slotValue || 1;

  const cashIn = tx.filter(isRealIncome).reduce((s, t) => s + t.amount, 0);
  const exp = tx.filter(isRealExpense);
  const hpp = exp.filter((t) => isHppCategory(t.expenseCategory)).reduce((s, t) => s + t.amount, 0);
  const owner = exp.filter(isOwnerWithdrawal).reduce((s, t) => s + t.amount, 0);
  const taxReserve = exp.filter(isTaxReserve).reduce((s, t) => s + t.amount, 0);
  const opexAll = exp
    .filter((t) => !isHppCategory(t.expenseCategory) && !isOwnerWithdrawal(t) && !isTaxReserve(t))
    .reduce((s, t) => s + t.amount, 0);
  const total = exp.reduce((s, t) => s + t.amount, 0);

  const live = projects.filter((p) => !p.archived);
  const deals = live
    .map((p) => ({ p, first: firstIncomeTs(p.id, transactions) }))
    .filter((x) => x.first !== undefined && inPeriod(period, x.first!) && !x.p.isDebtProject)
    .map((x) => ({ project: x.p, contract: x.p.totalValue, slots: x.p.totalValue / slot }));

  const handovers = live
    .filter((p) => p.status === "COMPLETED" && p.completedAt && inPeriod(period, p.completedAt))
    .map((p) => {
      const cost = projectCost(p.id, transactions);
      return { project: p, revenue: p.totalValue, cost, profit: p.totalValue - cost };
    });

  const revenue = handovers.reduce((s, h) => s + h.revenue, 0);
  const pCost = handovers.reduce((s, h) => s + h.cost, 0);
  // Beban usaha periode = pengeluaran non-HPP yang tidak ditautkan ke proyek (bukan prive/dividen)
  const opex = exp
    .filter((t) => !t.projectId && !isHppCategory(t.expenseCategory) && !isOwnerWithdrawal(t) && !isTaxReserve(t))
    .reduce((s, t) => s + t.amount, 0);
  const grossProfit = revenue - pCost;
  const netProfit = grossProfit - opex;

  // Rencana: tagihan terjadwal & serah terima terjadwal di periode ini (belum terjadi).
  // Yang sudah lewat jadwal tapi belum terjadi dianggap bergeser ke hari ini (periode berjalan).
  const todayD = atNoon(today).getTime();
  const eff = (ts: number) => Math.max(ts, todayD);
  const plannedIn: PeriodRecap["plannedIn"] = [];
  const plannedHandovers: PeriodRecap["plannedHandovers"] = [];
  for (const p of live) {
    const st = planStatus(p, transactions, today);
    if (!st) continue;
    for (const pay of st.payments) {
      if (pay.remaining > 0 && inPeriod(period, eff(pay.due))) {
        plannedIn.push({ project: p, label: pay.label, amount: pay.remaining, due: pay.due, overdue: pay.overdue });
      }
    }
    if (p.status === "ONGOING" && p.plan && inPeriod(period, eff(p.plan.handover))) {
      const cost = projectCost(p.id, transactions);
      const estCost = Math.max(cost, p.totalValue * HPP_EST_PCT(settings, p));
      plannedHandovers.push({ project: p, due: p.plan.handover, estProfit: p.totalValue - estCost });
    }
  }
  plannedIn.sort((a, b) => a.due - b.due);
  plannedHandovers.sort((a, b) => a.due - b.due);

  return {
    period,
    target: cap.target,
    slotsCapacity: cap.slots,
    cashIn,
    cashOut: { hpp, opex: opexAll, owner, other: Math.max(0, total - hpp - opexAll - owner), total },
    netCash: cashIn - total,
    deals,
    dealValue: deals.reduce((s, d) => s + d.contract, 0),
    dealSlots: deals.reduce((s, d) => s + d.slots, 0),
    handovers,
    handoverSlots: handovers.reduce((s, h) => s + h.revenue / slot, 0),
    revenue,
    projectCost: pCost,
    grossProfit,
    opex,
    netProfit,
    ownerDraw: owner,
    taxReserve,
    retained: netProfit - owner - taxReserve,
    plannedIn,
    plannedInTotal: plannedIn.reduce((s, x) => s + x.amount, 0),
    plannedHandovers,
    estProfit: plannedHandovers.reduce((s, x) => s + x.estProfit, 0),
    closed: !!settings.closedThrough && period.key <= settings.closedThrough,
  };
}

/** Proyeksi beberapa periode ke depan dari rencana proyek. */
export function forecast(
  from: PeriodInfo,
  n: number,
  projects: Project[],
  transactions: Transaction[],
  settings: FinanceSettings,
  today = Date.now(),
) {
  return Array.from({ length: n }, (_, i) => {
    const r = computePeriodRecap(shiftPeriod(from, i), projects, transactions, settings, today);
    return {
      period: r.period,
      target: r.target,
      realized: r.cashIn,
      plannedIn: r.plannedInTotal,
      handovers: r.handovers.length + r.plannedHandovers.length,
      profit: r.netProfit + r.estProfit,
    };
  });
}


// ---------- Hak prive per proyek (pengganti batas % omset) ----------

export interface PriveRight {
  project: Project;
  total: number; // hak prive seluruh proyek
  open: number; // hak yang sudah terbuka (uangnya sudah masuk, dan bahan sudah terbeli untuk kebijakan Des 2026)
  waitingBahan: number; // hak dari DP yang menunggu bahan terbeli penuh
  taken: number; // prive yang sudah dicatat untuk proyek ini
  remaining: number; // boleh diambil sekarang
  over: number; // kelebihan di atas hak terbuka
}

/** Prive dibatasi hak proyek: % kontrak, uangnya sudah masuk, dan (kebijakan Des 2026) bahan proyek sudah terbeli penuh. */
export function priveRights(projects: Project[], transactions: Transaction[], settings: FinanceSettings): PriveRight[] {
  return projects
    .filter((p) => !p.archived && p.totalValue > 0)
    .map((p) => {
      const pol = policyFor(p, settings);
      const received = transactions.filter((t) => t.projectId === p.id && isRealIncome(t)).reduce((a, t) => a + t.amount, 0);
      const shares = sharesFor(p, settings.shares);
      const fill = pol ? policyFill(p.totalValue, shares, pol, received) : undefined;
      const pr = projectPrive(p, transactions, shares, privePctFor(p, settings), fill, p.status === "COMPLETED");
      let dpOpen = pr.dpAvailable;
      let waitingBahan = 0;
      if (fill && pol?.order === "V2") {
        const bahanTarget = fill.find((b) => b.key === "BAHAN")?.amount ?? 0;
        const hppSpent = transactions.filter((t) => t.projectId === p.id && isHpp(t)).reduce((a, t) => a + t.amount, 0);
        if (hppSpent < bahanTarget) {
          waitingBahan = dpOpen;
          dpOpen = 0;
        }
      }
      // proyek tanpa kebijakan DP: hak sebanding uang yang sudah masuk
      const open = fill ? dpOpen + pr.lunasAvailable : pr.total * Math.min(1, received / p.totalValue);
      return {
        project: p,
        total: pr.total,
        open,
        waitingBahan,
        taken: pr.taken,
        remaining: Math.max(0, open - pr.taken),
        over: Math.max(0, pr.taken - open),
      };
    });
}
