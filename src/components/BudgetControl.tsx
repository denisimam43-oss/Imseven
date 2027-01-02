import React, { useState } from "react";
import { useFinance } from "../store/FinanceContext";
import { isRealIncome, isRealExpense, isHpp, sharesFor, privePctFor, isLegacyProject, LEGACY_POLICY, policyFill } from "../finance";
import { policyFor } from "../plan";
import { uiAlert, uiConfirm } from "../dialog";
import type { Project } from "../types";
import {
  isContingencyCategory,
  isFixedOpexCategory,
  isHppCategory,
  isOfficeOpexCategory,
  isPriveCategory,
  isReserveCategory,
} from "../categories";
import { formatRupiah, cn } from "../utils";
import { ShieldCheck, AlertTriangle, SlidersHorizontal, RotateCcw } from "lucide-react";

export function BudgetControl() {
  const { filteredTransactions, transactions, activeProjects, settings, isInPeriod } = useFinance();
  const sh = settings.shares;

  // --- Calculations for Budget Locks ---
  const rawOmset = filteredTransactions
    .filter((t) => isRealIncome(t))
    .reduce((sum, t) => sum + t.amount, 0);

  const markupFee = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isReserveCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const omset = rawOmset - markupFee; // Omset bersih perusahaan

  // Actual Expenses (excluding support transactions and tax reserve)
  const hppSpent = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isHppCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const kontingensiSpent = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isContingencyCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const priveSpent = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isPriveCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const opexKantorSpent = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isOfficeOpexCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const opexTetapSpent = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        isFixedOpexCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const totalExpense = filteredTransactions
    .filter(
      (t) =>
        isRealExpense(t) &&
        !isReserveCategory(t.expenseCategory)
    )
    .reduce((sum, t) => sum + t.amount, 0);

  const labaBersih = omset - totalExpense;
  const marginActual = omset > 0 ? (labaBersih / omset) * 100 : 0;
  const targetMargin = sh.profit + sh.prive;

  // Locks limits (mengikuti pengaturan porsi)
  // HPP dikunci per proyek dari NILAI KONTRAK (bukan dari DP yang sudah masuk).
  // Proyek dengan lock khusus memakai porsinya sendiri.
  const hppRows = activeProjects.map((p) => {
    const ps = sharesFor(p, sh);
    const lock = Math.round((p.totalValue * (ps.bahan + ps.labour)) / 100);
    const spent = transactions.filter((t) => t.projectId === p.id && isHpp(t)).reduce((a, t) => a + t.amount, 0);
    // Dana HPP yang tersedia dari DP: bucket bahan + labour tahap DP (Rekening HPP Proyek) menurut aturan proyek itu.
    const pol = policyFor(p, settings);
    let dpHpp = 0;
    let funded = 0;
    if (pol) {
      const received = transactions.filter((t) => t.projectId === p.id && isRealIncome(t)).reduce((a, t) => a + t.amount, 0);
      const fill = policyFill(p.totalValue, sharesFor(p, sh), pol, received);
      const hppBuckets = fill.filter((b) => b.account === "REK2");
      dpHpp = Math.round(hppBuckets.filter((b) => b.stage === "DP").reduce((a, b) => a + b.amount, 0));
      funded = Math.round(hppBuckets.reduce((a, b) => a + b.filled, 0));
    }
    return { p, ps, lock, spent, dpHpp, funded, order: pol?.order };
  });
  const lockHPP = hppRows.reduce((a, r) => a + r.lock, 0);
  const hppSpentProjects = hppRows.reduce((a, r) => a + r.spent, 0);
  const lockKontingensi = hppRows.reduce((a, r) => a + Math.round((r.p.totalValue * r.ps.kontingensi) / 100), 0);
  const kontingensiSpentProjects = transactions
    .filter((t) => isRealExpense(t) && isContingencyCategory(t.expenseCategory) && hppRows.some((r) => r.p.id === t.projectId))
    .reduce((a, t) => a + t.amount, 0);

  // Gotong royong: setiap proyek yang MASIH BERJALAN (belum serah terima) menyumbang dari nilai kontraknya
  // ops kantor, biaya tetap, dan prive. Jumlahnya dibandingkan dengan target (pagu) per bulan.
  const privePct = settings.privePct ?? 10;
  const gotong = activeProjects
    .filter((p) => p.status !== "COMPLETED")
    .map((p) => {
      const ps = sharesFor(p, sh);
      return {
        p,
        ops: Math.round((p.totalValue * ps.ops) / 100),
        tetap: Math.round((p.totalValue * ps.expense) / 100),
        prive: Math.round((p.totalValue * privePctFor(p, settings)) / 100),
      };
    });
  const kontrakBerjalan = gotong.reduce((a, g) => a + g.p.totalValue, 0);
  const lockOpexKantor = gotong.reduce((a, g) => a + g.ops, 0);
  const lockOpexTetap = gotong.reduce((a, g) => a + g.tetap, 0);
  const lockPrive = gotong.reduce((a, g) => a + g.prive, 0);
  // Sisa ops (sumbangan ops dikurangi belanja ops) dialihkan untuk menutup biaya tetap
  const opsSisa = Math.max(0, lockOpexKantor - opexKantorSpent);
  const tutupTetap = lockOpexTetap + opsSisa;

  const dpHppTotal = hppRows.reduce((a, r) => a + r.dpHpp, 0);
  const hppFundedTotal = hppRows.reduce((a, r) => a + r.funded, 0);
  const hppNote =
    lockHPP > 0 && hppRows.some((r) => r.order)
      ? dpHppTotal >= lockHPP
        ? `HPP penuh dari DP · dana masuk ${formatRupiah(Math.min(hppFundedTotal, lockHPP))}`
        : `Dari DP ${formatRupiah(dpHppTotal)}, sisa ${formatRupiah(lockHPP - dpHppTotal)} dari pelunasan · dana masuk ${formatRupiah(hppFundedTotal)}`
      : "Bahan + tukang, dari nilai kontrak";

  const budgetCards = [
    {
      title: `HPP proyek (Lock ${sh.bahan + sh.labour}% kontrak)`,
      limit: lockHPP,
      actual: hppSpentProjects,
      isOver: hppSpentProjects > lockHPP && lockHPP > 0,
      note: hppNote,
      color: "amber",
    },
    {
      title: `Ops Kantor / Petty (Lock ${sh.ops}% kontrak)`,
      target: settings.monthlyOffice,
      limit: lockOpexKantor,
      actual: opexKantorSpent,
      isOver: opexKantorSpent > lockOpexKantor && lockOpexKantor > 0,
      note: opsSisa > 0 ? `Sisa ${formatRupiah(opsSisa)} dialihkan ke biaya tetap` : "ATK, listrik, survei, konsumsi",
      color: "blue",
    },
    {
      title: `Tak Terduga (Lock ${sh.kontingensi}% kontrak)`,
      limit: lockKontingensi,
      actual: kontingensiSpentProjects,
      isOver: kontingensiSpentProjects > lockKontingensi && lockKontingensi > 0,
      note: "Kontingensi proyek, perbaikan workshop, revisi",
      color: "indigo",
    },
    {
      title: `Prive (Lock ${privePct}% kontrak)`,
      limit: lockPrive,
      actual: priveSpent,
      isOver: priveSpent > lockPrive && lockPrive > 0,
      note: `Hak ${privePct}% kontrak proyek berjalan`,
      color: "purple",
    },
    {
      title: `Biaya Tetap (Lock ${sh.expense}% kontrak)`,
      target: settings.monthlyExpense,
      limit: tutupTetap,
      actual: opexTetapSpent,
      isOver: opexTetapSpent > tutupTetap && tutupTetap > 0,
      note: opsSisa > 0 ? `Termasuk sisa ops ${formatRupiah(opsSisa)} · gaji, sewa, iklan, cicilan` : "Gaji, sewa, iklan, cicilan",
      color: "rose",
    },
  ];

  return (
    <div className="mb-8">
      <div className="flex items-center justify-between mb-4 px-1">
        <div>
          <h3 className="font-bold text-slate-800 text-lg">
            Harga Lock & Budget Control
          </h3>
          <p className="text-xs text-slate-500 font-medium">
            Semua lock dihitung dari nilai kontrak per proyek. Ops kantor, biaya tetap, dan prive: gotong royong proyek yang masih
            berjalan (belum serah terima), dibandingkan dengan target per bulan.
          </p>
        </div>
      </div>

      <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-2xl flex flex-wrap gap-x-6 gap-y-1 text-xs text-slate-600">
        <span>
          Proyek berjalan (gotong royong): <b className="font-mono text-slate-900">{formatRupiah(kontrakBerjalan)}</b> ({gotong.length} proyek)
        </span>
        {settings.monthlyExpense > 0 && tutupTetap < settings.monthlyExpense && (
          <span className="text-amber-700 font-semibold">
            Biaya tetap baru tertutup {Math.round((tutupTetap / settings.monthlyExpense) * 100)}% dari target{" "}
            {formatRupiah(settings.monthlyExpense)} (termasuk sisa ops): butuh kontrak berjalan ±
            {formatRupiah(Math.max(0, Math.round(((settings.monthlyExpense - tutupTetap) * 100) / (sh.expense || 1))))} lagi.
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {/* Main Budgets */}
        {budgetCards.map((card, i) => {
          const percentage =
            card.limit > 0 ? Math.min((card.actual / card.limit) * 100, 100) : 0;
          return (
            <div
              key={i}
              className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm flex flex-col justify-between"
            >
              <div>
                <div className="flex justify-between items-start mb-2">
                  <h4 className="font-bold text-slate-700 text-xs uppercase tracking-wider">
                    {card.title}
                  </h4>
                  <span
                    className={cn(
                      "text-[10px] font-bold px-2 py-0.5 rounded-full inline-flex items-center gap-1",
                      card.isOver
                        ? "bg-rose-100 text-rose-700"
                        : "bg-emerald-100 text-emerald-700"
                    )}
                  >
                    {card.isOver ? (
                      <>
                        <AlertTriangle size={11} /> OVER
                      </>
                    ) : (
                      <>
                        <ShieldCheck size={11} /> SAFE
                      </>
                    )}
                  </span>
                </div>
                <div className="flex justify-between text-xs font-semibold text-slate-400 mb-2">
                  <span>Lock Budget:</span>
                  <span className="font-mono text-slate-700">
                    {formatRupiah(card.limit)}
                  </span>
                </div>
                {"target" in card && card.target ? (
                  <div className="flex justify-between text-[11px] font-semibold mb-2">
                    <span className="text-slate-400">Target per bulan:</span>
                    <span className={cn("font-mono", card.limit >= card.target ? "text-emerald-600" : "text-amber-600")}>
                      {formatRupiah(card.target)} · {Math.round((card.limit / card.target) * 100)}%
                    </span>
                  </div>
                ) : null}
                <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden mb-3">
                  <div
                    className={cn(
                      "h-full transition-all duration-500",
                      card.isOver ? "bg-rose-500" : "bg-emerald-500"
                    )}
                    style={{ width: `${percentage}%` }}
                  />
                </div>
              </div>
              <div className="pt-2.5 border-t border-slate-100 mt-1 flex items-baseline justify-between">
                <div>
                  <p className="text-[10px] text-slate-400 font-semibold uppercase tracking-wider">
                    Terpakai:
                  </p>
                  <p
                    className={cn(
                      "text-base font-bold font-mono",
                      card.isOver ? "text-rose-600" : "text-slate-800"
                    )}
                  >
                    {formatRupiah(card.actual)}
                  </p>
                </div>
                <p className="text-[10px] leading-snug text-slate-400 max-w-[55%] text-right">
                  {card.note}
                </p>
              </div>
            </div>
          );
        })}

        {/* Margin Kinerja */}
        <div className="bg-slate-900 p-5 rounded-2xl shadow-sm text-white flex flex-col justify-between border border-slate-800">
          <div>
            <div className="flex justify-between items-start mb-2">
              <h4 className="font-bold text-slate-200 text-xs uppercase tracking-wider">
                Margin Laba Bersih (target {targetMargin}%)
              </h4>
              <span
                className={cn(
                  "text-[10px] font-bold px-2 py-0.5 rounded-full",
                  marginActual >= targetMargin
                    ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/30"
                    : "bg-amber-500/20 text-amber-300 border border-amber-500/30"
                )}
              >
                TARGET {targetMargin}%
              </span>
            </div>
            <div className="flex justify-between text-xs text-slate-400 mb-2">
              <span>Profit Riil:</span>
              <span className="font-mono font-bold text-white">
                {formatRupiah(labaBersih)}
              </span>
            </div>
          </div>
          <div className="pt-3 border-t border-slate-800 mt-2">
            <div className="flex items-baseline justify-between">
              <div>
                <p className="text-[10px] text-slate-400 uppercase tracking-wider">
                  Margin Aktual
                </p>
                <p
                  className={cn(
                    "text-2xl font-bold font-mono",
                    marginActual >= targetMargin
                      ? "text-emerald-400"
                      : "text-amber-400"
                  )}
                >
                  {marginActual.toFixed(1)}%
                </p>
              </div>
              <p className="text-[10px] text-slate-400 text-right">
                Dari total omset bersih
              </p>
            </div>
          </div>
        </div>
      </div>

      <ProjectBudgetLocks rows={hppRows} />

      {gotong.length > 0 && (
        <div className="mt-4 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-5 py-3.5 border-b border-slate-100">
            <h4 className="font-bold text-slate-800 text-sm">Gotong royong biaya kantor</h4>
            <p className="text-[11px] text-slate-500">
              Sumbangan tiap proyek berjalan dari nilai kontraknya: ops {sh.ops}%, biaya tetap {sh.expense}%, prive {privePct}%. Proyek keluar dari
              hitungan setelah serah terima. Proyek yang dibuat sebelum kebijakan Des 2026 tetap memakai porsi lama.
            </p>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
                <tr>
                  <th className="text-left px-4 py-2 font-bold">Proyek</th>
                  <th className="text-right px-3 py-2 font-bold">Nilai kontrak</th>
                  <th className="text-right px-3 py-2 font-bold">Ops kantor</th>
                  <th className="text-right px-3 py-2 font-bold">Biaya tetap</th>
                  <th className="text-right px-3 py-2 font-bold">Prive</th>
                </tr>
              </thead>
              <tbody>
                {gotong.map((g) => (
                  <tr key={g.p.id} className="border-t border-slate-100">
                    <td className="px-4 py-2 font-semibold text-slate-800">{g.p.name}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-700">{formatRupiah(g.p.totalValue)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatRupiah(g.ops)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatRupiah(g.tetap)}</td>
                    <td className="px-3 py-2 text-right font-mono">{formatRupiah(g.prive)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-slate-200 bg-slate-50 font-bold">
                  <td className="px-4 py-2 text-slate-900">Total gotong royong</td>
                  <td className="px-3 py-2 text-right font-mono">{formatRupiah(kontrakBerjalan)}</td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatRupiah(lockOpexKantor)}
                    <div className="text-[10px] font-semibold text-slate-500">dari target {formatRupiah(settings.monthlyOffice)}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono">
                    {formatRupiah(lockOpexTetap)}
                    <div className="text-[10px] font-semibold text-slate-500">dari target {formatRupiah(settings.monthlyExpense)}</div>
                  </td>
                  <td className="px-3 py-2 text-right font-mono">{formatRupiah(lockPrive)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

type HppRow = {
  p: Project;
  ps: { bahan: number; labour: number; kontingensi: number };
  lock: number;
  spent: number;
  dpHpp: number; // bagian HPP yang didanai dari DP menurut aturan proyek
  funded: number; // dana HPP yang sudah masuk (uang klien yang sudah diterima)
  order?: "V1" | "V2" | "V3";
};

/** Lock budget per proyek. Owner & Finance bisa menyesuaikan porsi bahan, labour, dan tak terduga per proyek. */
function ProjectBudgetLocks({ rows }: { rows: HppRow[] }) {
  const { settings, can, setProjectBudgetLock, migrateProjectPolicy } = useFinance();
  const migrate = async (r: HppRow, toV3 = false) => {
    if (
      !(await uiConfirm(
        toV3
          ? `Pindahkan ${r.p.name} ke V3 (seluruh HPP 53% dari DP)?\n\nDP 60% = bahan 43 + labour 10 + prive 7; pelunasan 40% = ops ${sh.ops} + biaya tetap ${sh.expense} + kontingensi ${sh.kontingensi} + profit ${sh.profit}. Bila pembagian DP yang sudah tercatat berbeda, aplikasi membuat satu arahan transfer koreksi.`
          :
        `Pindahkan ${r.p.name} ke kebijakan Des 2026?\n\nPorsi proyek ini menjadi bahan ${sh.bahan}, labour ${sh.labour}, ops ${sh.ops}, prive ${sh.prive}, biaya tetap ${sh.expense}, kontingensi ${sh.kontingensi}, profit ${sh.profit}. Bila pembagian DP yang sudah tercatat berbeda, aplikasi membuat satu arahan transfer koreksi.`,
      ))
    )
      return;
    const res = migrateProjectPolicy(r.p.id);
    await uiAlert(res.message);
  };
  const sh = settings.shares;
  const editable = can("adjustBudget");
  const [editId, setEditId] = useState<string | null>(null);
  const [form, setForm] = useState({ bahan: "", labour: "", kontingensi: "", note: "" });

  const open = (r: HppRow) => {
    setEditId(r.p.id);
    setForm({ bahan: String(r.ps.bahan), labour: String(r.ps.labour), kontingensi: String(r.ps.kontingensi), note: r.p.budgetLock?.note ?? "" });
  };
  const num = (v: string) => Number(String(v).replace(",", "."));
  const save = async (r: HppRow) => {
    const res = setProjectBudgetLock(r.p.id, { bahan: num(form.bahan), labour: num(form.labour), kontingensi: num(form.kontingensi), note: form.note });
    if (!res.ok) return void uiAlert(res.message);
    setEditId(null);
  };
  const reset = (r: HppRow) => {
    const res = setProjectBudgetLock(r.p.id, null);
    if (!res.ok) return void uiAlert(res.message);
    setEditId(null);
  };
  if (rows.length === 0) return null;

  const editRow = rows.find((r) => r.p.id === editId);
  const base = editRow && isLegacyProject(editRow.p) ? LEGACY_POLICY.shares : sh;
  const fDelta = num(form.bahan) - base.bahan + (num(form.labour) - base.labour) + (num(form.kontingensi) - base.kontingensi);

  return (
    <div className="mt-4 bg-white border border-slate-200 rounded-2xl shadow-sm overflow-hidden">
      <div className="px-5 py-3.5 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-1">
        <div>
          <h4 className="font-bold text-slate-800 text-sm">Lock budget per proyek</h4>
          <p className="text-[11px] text-slate-500">
            Standar: bahan {sh.bahan}% + labour {sh.labour}% = HPP {sh.bahan + sh.labour}% dari nilai kontrak, tak terduga {sh.kontingensi}%.
            {editable ? " Ubah bila proyek tidak bisa memakai porsi standar; selisihnya diambil dari porsi profit proyek." : " Penyesuaian dilakukan Owner atau Kepala Finance."}
          </p>
        </div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead className="bg-slate-50 text-slate-500 uppercase tracking-wider text-[10px]">
            <tr>
              <th className="text-left px-4 py-2 font-bold">Proyek</th>
              <th className="text-right px-3 py-2 font-bold">Nilai kontrak</th>
              <th className="text-right px-3 py-2 font-bold">Lock HPP</th>
              <th className="text-right px-3 py-2 font-bold">HPP dari DP</th>
              <th className="text-right px-3 py-2 font-bold">Terpakai</th>
              <th className="text-right px-3 py-2 font-bold">Sisa</th>
              {editable && <th className="px-3 py-2" />}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pctLock = r.ps.bahan + r.ps.labour;
              const over = r.spent > r.lock && r.lock > 0;
              const editing = editId === r.p.id;
              return (
                <React.Fragment key={r.p.id}>
                  <tr className="border-t border-slate-100 align-top">
                    <td className="px-4 py-2.5">
                      <div className="font-semibold text-slate-800">{r.p.name}</div>
                      {r.p.budgetLock ? (
                        <div className="text-[10px] text-indigo-700 font-semibold mt-0.5">
                          Lock khusus · {r.p.budgetLock.note} · {r.p.budgetLock.by}
                        </div>
                      ) : (
                        <div className="text-[10px] text-slate-400 mt-0.5">{isLegacyProject(r.p) ? "Standar · kebijakan lama" : "Standar"}</div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-700">{formatRupiah(r.p.totalValue)}</td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                      {formatRupiah(r.lock)}
                      <div className="text-[10px] text-slate-400">
                        {Number(pctLock.toFixed(2))}% (bahan {r.ps.bahan}, labour {r.ps.labour})
                      </div>
                    </td>
                    <td className="px-3 py-2.5 text-right font-mono text-slate-800">
                      {r.order ? formatRupiah(r.dpHpp) : "-"}
                      {r.order && (
                        <div className={cn("text-[10px] font-sans font-semibold", r.dpHpp >= r.lock ? "text-emerald-700" : "text-amber-700")}>
                          {r.dpHpp >= r.lock ? "HPP penuh dari DP" : `sisa ${formatRupiah(r.lock - r.dpHpp)} dari pelunasan`}
                        </div>
                      )}
                      {r.order && (
                        <div className="text-[10px] font-sans text-slate-400">masuk {formatRupiah(Math.min(r.funded, r.lock))}</div>
                      )}
                    </td>
                    <td className={cn("px-3 py-2.5 text-right font-mono", over ? "text-rose-600 font-bold" : "text-slate-700")}>
                      {formatRupiah(r.spent)}
                    </td>
                    <td className={cn("px-3 py-2.5 text-right font-mono", over ? "text-rose-600 font-bold" : "text-emerald-700")}>
                      {over ? `lebih ${formatRupiah(r.spent - r.lock)}` : formatRupiah(r.lock - r.spent)}
                    </td>
                    {editable && (
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <button
                          onClick={() => (editing ? setEditId(null) : open(r))}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 hover:bg-slate-50"
                        >
                          <SlidersHorizontal size={12} /> {editing ? "Tutup" : "Atur"}
                        </button>
                        {!isLegacyProject(r.p) && r.order === "V2" && settings.policyV3From && r.p.status !== "COMPLETED" && (
                          <button
                            onClick={() => migrate(r, true)}
                            className="ml-1.5 inline-flex items-center gap-1 px-2.5 py-1.5 border border-emerald-200 bg-emerald-50 rounded-lg text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                          >
                            Pindah ke V3
                          </button>
                        )}
                        {isLegacyProject(r.p) && settings.policyV2From && r.p.status !== "COMPLETED" && (
                          <button
                            onClick={() => migrate(r)}
                            className="ml-1.5 inline-flex items-center gap-1 px-2.5 py-1.5 border border-indigo-200 bg-indigo-50 rounded-lg text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                          >
                            Pindah ke Des 2026
                          </button>
                        )}
                      </td>
                    )}
                  </tr>
                  {editing && (
                    <tr className="bg-indigo-50/50 border-t border-indigo-100">
                      <td colSpan={editable ? 7 : 6} className="px-4 py-3">
                        <div className="grid grid-cols-3 gap-2 max-w-md">
                          {(["bahan", "labour", "kontingensi"] as const).map((k) => (
                            <label key={k} className="text-[11px] font-semibold text-slate-600">
                              {k === "kontingensi" ? "Tak terduga" : k === "bahan" ? "Bahan" : "Labour"} (%)
                              <input
                                inputMode="decimal"
                                value={form[k]}
                                onChange={(e) => setForm({ ...form, [k]: e.target.value })}
                                className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded-lg font-mono text-xs bg-white"
                              />
                            </label>
                          ))}
                        </div>
                        <label className="block mt-2 text-[11px] font-semibold text-slate-600 max-w-md">
                          Alasan (wajib)
                          <input
                            value={form.note}
                            onChange={(e) => setForm({ ...form, note: e.target.value })}
                            placeholder="mis. material impor, harga bahan naik"
                            className="mt-1 w-full px-2 py-1.5 border border-slate-300 rounded-lg text-xs bg-white"
                          />
                        </label>
                        <p className="text-[11px] text-slate-600 mt-2">
                          Lock HPP baru:{" "}
                          <b>{formatRupiah(Math.round((r.p.totalValue * (num(form.bahan) + num(form.labour) || 0)) / 100))}</b> · porsi profit proyek
                          menjadi <b className={base.profit - fDelta < 0 ? "text-rose-600" : ""}>{Number((base.profit - (fDelta || 0)).toFixed(2))}%</b>.
                          Berlaku untuk alokasi uang masuk berikutnya; transfer yang sudah tercatat tidak berubah.
                        </p>
                        <div className="flex gap-2 mt-2.5">
                          <button onClick={() => save(r)} className="px-3 py-1.5 bg-slate-900 text-white rounded-lg text-[11px] font-bold uppercase tracking-wider">
                            Simpan lock
                          </button>
                          {r.p.budgetLock && (
                            <button
                              onClick={() => reset(r)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-white border border-slate-300 rounded-lg text-[11px] font-bold text-slate-700 uppercase tracking-wider"
                            >
                              <RotateCcw size={12} /> Kembali ke standar
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
