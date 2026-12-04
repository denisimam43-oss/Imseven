import React from "react";
import { useFinance } from "../store/FinanceContext";
import { isRealIncome, isRealExpense, priveLimit } from "../finance";
import {
  isContingencyCategory,
  isFixedOpexCategory,
  isHppCategory,
  isOfficeOpexCategory,
  isPriveCategory,
  isReserveCategory,
} from "../categories";
import { formatRupiah, cn } from "../utils";
import { ShieldCheck, AlertTriangle } from "lucide-react";

export function BudgetControl() {
  const { filteredTransactions, settings } = useFinance();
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
  const pl = priveLimit(omset, {
    privePct: settings.privePct ?? 10,
    priveReducedPct: settings.priveReducedPct ?? 5,
    priveFullOmset: settings.priveFullOmset ?? 300000000,
  });
  const lockHPP = (omset * (sh.bahan + sh.labour)) / 100;
  const lockKontingensi = (omset * sh.kontingensi) / 100;
  const lockPrive = pl.limit;
  const lockOpexKantor = settings.monthlyOffice; // pagu per bulan
  const lockOpexTetap = (omset * sh.expense) / 100;

  const budgetCards = [
    {
      title: `HPP (Lock ${sh.bahan + sh.labour}%)`,
      limit: lockHPP,
      actual: hppSpent,
      isOver: hppSpent > lockHPP && lockHPP > 0,
      note: "Bahan Baku & Upah Tukang (dari DP)",
      color: "amber",
    },
    {
      title: `Ops Kantor (${sh.ops}%, pagu ${formatRupiah(settings.monthlyOffice)})`,
      limit: lockOpexKantor,
      actual: opexKantorSpent,
      isOver: opexKantorSpent > lockOpexKantor && lockOpexKantor > 0,
      note: "ATK, Listrik, Survey, dll (dari DP)",
      color: "blue",
    },
    {
      title: `Tak Terduga (Lock ${sh.kontingensi}%)`,
      limit: lockKontingensi,
      actual: kontingensiSpent,
      isOver: kontingensiSpent > lockKontingensi && lockKontingensi > 0,
      note: "Kontingensi proyek, perbaikan workshop, revisi",
      color: "indigo",
    },
    {
      title: `Prive (batas ${pl.pct}% omset)`,
      limit: lockPrive,
      actual: priveSpent,
      isOver: priveSpent > lockPrive && lockPrive > 0,
      note: pl.full ? `Hak ${settings.privePct ?? 10}% per proyek, cair penuh` : `Omset di bawah ${formatRupiah(settings.priveFullOmset ?? 300000000)}: sisa hak ditunda`,
      color: "purple",
    },
    {
      title: `Biaya Tetap Expense (Lock ${sh.expense}%)`,
      limit: lockOpexTetap,
      actual: opexTetapSpent,
      isOver: opexTetapSpent > lockOpexTetap && lockOpexTetap > 0,
      note: "Sewa Kantor & Salary Staff (dari DP)",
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
            Firewall alokasi anggaran ketat sesuai SOP Seven Interior untuk mencegah pembengkakan biaya.
          </p>
        </div>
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
                <p className="text-[10px] text-slate-400 max-w-[140px] text-right truncate">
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
    </div>
  );
}
