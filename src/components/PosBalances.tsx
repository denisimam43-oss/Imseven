import React, { useMemo, useState } from "react";
import { useFinance } from "../store/FinanceContext";
import { computePosBalances, PosRow } from "../posBalances";
import { formatRupiah } from "../utils";
import { cn } from "../utils";
import { AlertTriangle, ChevronDown, ChevronUp } from "lucide-react";

/** Saldo tiap pos dari dana yang sudah dibagikan (DP/pelunasan). Minus = belanja melebihi dana pos itu. */
export function PosBalances() {
  const { projects, transactions, balances } = useFinance();
  const settings = useFinance().settings;
  const rows = useMemo(() => computePosBalances(projects, transactions, settings), [projects, transactions, settings]);
  const over = rows.filter((r) => r.left < 0);
  const [open, setOpen] = useState(false);
  const show = open || over.length > 0;

  const card: Record<"REK2" | "REK3", number> = { REK2: balances.rek2, REK3: balances.rek3 };
  const block = (acct: "REK2" | "REK3", title: string, note: string) => {
    const list = rows.filter((r) => r.account === acct);
    const sum = list.reduce((a, r) => a + r.left, 0);
    const diff = card[acct] - sum;
    return (
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200">
          <p className="text-xs font-bold text-slate-700">{title}</p>
          <p className="text-[11px] text-slate-500">{note}</p>
        </div>
        <table className="w-full text-xs">
          <thead>
            <tr className="text-[10px] uppercase tracking-wider text-slate-400">
              <th className="text-left px-3 py-1.5 font-bold">Pos</th>
              <th className="text-right px-3 py-1.5 font-bold">Dibagikan</th>
              <th className="text-right px-3 py-1.5 font-bold">Terpakai</th>
              <th className="text-right px-3 py-1.5 font-bold">Sisa</th>
            </tr>
          </thead>
          <tbody>
            {list.map((r: PosRow) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="px-3 py-2 text-slate-700">
                  {r.label}
                  {r.projectName && <div className="text-[10px] text-slate-400">{r.projectName}</div>}
                </td>
                <td className="px-3 py-2 text-right font-mono text-slate-600">{formatRupiah(r.allocated)}</td>
                <td className="px-3 py-2 text-right font-mono text-slate-600">{formatRupiah(r.spent)}</td>
                <td className={cn("px-3 py-2 text-right font-mono font-bold", r.left < 0 ? "text-rose-600" : "text-emerald-700")}>
                  {formatRupiah(r.left)}
                  {r.left < 0 && <div className="text-[10px] font-sans font-bold">OVER</div>}
                </td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr><td colSpan={4} className="px-3 py-3 text-slate-400">Belum ada pos berjalan.</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr className="border-t border-slate-200 bg-slate-50">
              <td colSpan={3} className="px-3 py-2 text-slate-600">Jumlah sisa semua pos</td>
              <td className="px-3 py-2 text-right font-mono font-bold text-slate-800">{formatRupiah(sum)}</td>
            </tr>
            <tr>
              <td colSpan={3} className="px-3 py-2 text-slate-600">Saldo kartu rekening</td>
              <td className="px-3 py-2 text-right font-mono font-bold text-slate-800">{formatRupiah(card[acct])}</td>
            </tr>
            <tr className="border-t border-slate-100">
              <td colSpan={3} className="px-3 py-2 text-slate-500">
                Selisih (transfer sisa bahan, talangan, penyesuaian, arahan belum dikerjakan)
              </td>
              <td className={cn("px-3 py-2 text-right font-mono", Math.abs(diff) < 1 ? "text-slate-400" : "text-amber-700 font-bold")}>
                {formatRupiah(diff)}
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
    );
  };

  return (
    <div className="mt-4">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex items-center gap-2 text-xs font-bold text-slate-600 hover:text-slate-900"
      >
        {show ? <ChevronUp size={14} /> : <ChevronDown size={14} />} Saldo per pos dari dana yang sudah dibagikan
        {over.length > 0 && (
          <span className="rounded-full bg-rose-100 text-rose-700 px-2 py-0.5 text-[10px]">{over.length} pos over</span>
        )}
      </button>
      {over.length > 0 && (
        <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50 p-3 text-xs text-rose-800 space-y-0.5">
          <p className="font-bold flex items-center gap-1.5"><AlertTriangle size={14} /> Belanja melebihi dana pos yang sudah dibagikan:</p>
          {over.map((r) => (
            <p key={r.id}>
              {r.label}{r.projectName ? ` · ${r.projectName}` : ""}: over {formatRupiah(-r.left)} (dibagikan {formatRupiah(r.allocated)}, terpakai {formatRupiah(r.spent)})
            </p>
          ))}
          <p className="text-rose-700/80 pt-1">Dana pos lain atau dana HPP proyek terpakai untuk menutupnya. Tutup dari pelunasan berikutnya atau catat sebagai talangan atas izin Owner.</p>
        </div>
      )}
      {show && (
        <div className="grid md:grid-cols-2 gap-3 mt-2">
          {block("REK2", "Rekening HPP Proyek", "Per proyek berjalan: dana bahan dan labour dari DP dikurangi belanja.")}
          {block("REK3", "Rekening Operasional", "Gabungan semua proyek: dana yang dibagikan dari DP dan pelunasan dikurangi pengeluaran per jenis.")}
        </div>
      )}
    </div>
  );
}
