import React, { useState } from "react";
import { useFinance } from "../store/FinanceContext";
import { formatRupiah } from "../utils";
import { rek3DeficitShares } from "../finance";
import { Wallet, Briefcase, Building2, TrendingUp, Edit2, Check, X } from "lucide-react";
import { RekeningType } from "../types";
import { OpeningBalance } from "./OpeningBalance";
import { uiAlert, uiConfirm, uiPrompt } from "../dialog";

const CARDS: {
  key: RekeningType;
  title: string;
  sub: string;
  hint: string;
  icon: React.ReactNode;
  iconCls: string;
}[] = [
  {
    key: "REK1",
    title: "Rekening Transit",
    sub: "Rek 1 • BCA • Semua uang klien masuk",
    hint: "Idealnya mendekati 0 setelah dialokasikan",
    icon: <TrendingUp size={20} />,
    iconCls: "bg-navy-50 text-navy-600",
  },
  {
    key: "REK2",
    title: "Rekening HPP Proyek",
    sub: "Rek 2 • Blu • Bahan & labour",
    hint: "Untuk bahan & tukang proyek berjalan",
    icon: <Briefcase size={20} />,
    iconCls: "bg-amber-50 text-amber-500",
  },
  {
    key: "REK3",
    title: "Rekening Operasional",
    sub: "Rek 3 • BCA • Ops, biaya tetap, kontingensi, prive (dicairkan ke SeaBank)",
    hint: "Gaji, sewa, iklan, operasional",
    icon: <Building2 size={20} />,
    iconCls: "bg-sky-50 text-sky-500",
  },
  {
    key: "REK4",
    title: "Rekening Profit",
    sub: "Rek 4 • Bank Jago • Profit setelah serah terima",
    hint: "Laba, cadangan, dividen",
    icon: <Wallet size={20} />,
    iconCls: "bg-emerald-50 text-emerald-500",
  },
];

export function AccountCards() {
  const { balances, adjustBalance, addTransfer, pendingTransfers, can, activeProjects, transactions } = useFinance();
  const pendingNet = (k: RekeningType) =>
    pendingTransfers.reduce((s, t) => s + (t.toAccount === k ? t.amount : 0) - (t.fromAccount === k ? t.amount : 0), 0);
  const [editing, setEditing] = useState<RekeningType | null>(null);
  const [editValue, setEditValue] = useState("");

  const value: Record<RekeningType, number> = {
    REK1: balances.rek1,
    REK2: balances.rek2,
    REK3: balances.rek3,
    REK4: balances.rek4,
  };
  const total = balances.rek1 + balances.rek2 + balances.rek3 + balances.rek4;

  // REK3 minus berarti belanja operasional sudah memakai uang DP yang masih tertahan di REK2 (satu kolam uang klien).
  const rek3Deficit = Math.max(0, Math.round(-balances.rek3));
  const shares = rek3DeficitShares(activeProjects, transactions, balances.rek3);
  const coverable = Array.from(shares.values()).reduce((a, x) => a + x, 0);
  const coverRek3 = async () => {
    if (
      !await uiConfirm(
        `Tutup minus Rekening Operasional ${formatRupiah(coverable)} dari Rekening HPP Proyek?\n\nIni mencatat transfer REK2 → REK3 sebesar ${formatRupiah(coverable)}. Saldo REK2 turun menjadi ${formatRupiah(balances.rek2 - coverable)} dan REK3 menjadi ${formatRupiah(balances.rek3 + coverable)}.\n\nLakukan setelah pemindahan dana yang sama dikerjakan di bank. Dana HPP yang terpakai untuk biaya operasional tetap terlihat sebagai pos over di panel Saldo per pos.`,
      )
    )
      return;
    shares.forEach((amt, projectId) => {
      addTransfer("REK2", "REK3", amt, "Tutup minus Rek Operasional dari dana DP (Rek HPP)", Date.now(), projectId);
    });
  };

  const save = async (key: RekeningType) => {
    const n = Number(editValue.replace(/[^\d-]/g, ""));
    if (Number.isNaN(n)) return;
    const diff = n - value[key];
    if (
      diff !== 0 &&
      !await uiConfirm(
        `Sesuaikan saldo ${key} menjadi ${formatRupiah(n)}?\nSelisih ${formatRupiah(diff)} akan dicatat sebagai "Penyesuaian Saldo" (bukan omset/biaya). Lakukan hanya setelah mencocokkan dengan saldo bank.`,
      )
    )
      return;
    let reason: string | undefined;
    if (diff !== 0) {
      const input = await uiPrompt("Tulis penyebab selisih (wajib, minimal 5 karakter). Contoh: biaya admin bank, nota belum dicatat.");
      if (input === null) return;
      if (input.trim().length < 5) return void uiAlert("Penyebab selisih wajib diisi agar penyesuaian bisa ditelusuri.");
      reason = input.trim();
    }
    adjustBalance(key, n, reason);
    setEditing(null);
  };

  return (
    <div className="mb-8">
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        {CARDS.map((c) => (
          <div key={c.key} className="bg-white p-5 rounded-2xl border border-slate-200 shadow-sm relative overflow-hidden group">
            <div className="absolute top-0 right-0 w-32 h-32 bg-slate-50 rounded-bl-full -mr-16 -mt-16 transition-transform group-hover:scale-110" />
            <div className="flex items-center justify-between mb-4 relative z-10">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">{c.title}</p>
                <p className="text-[10px] text-slate-400 font-bold uppercase">{c.sub}</p>
              </div>
              <div className={`w-10 h-10 rounded-lg flex items-center justify-center ${c.iconCls}`}>{c.icon}</div>
            </div>
            <div className="relative z-10">
              {editing === c.key ? (
                <div className="flex items-center gap-2">
                  <input
                    type="number"
                    value={editValue}
                    onChange={(e) => setEditValue(e.target.value)}
                    className="w-36 px-2 py-1 bg-slate-50 border border-slate-200 rounded-lg text-lg font-bold text-slate-800 focus:outline-none focus:ring-1 focus:ring-navy-500"
                    autoFocus
                  />
                  <button onClick={() => save(c.key)} className="p-1 bg-green-50 text-green-600 rounded hover:bg-green-100" title="Simpan">
                    <Check size={16} />
                  </button>
                  <button onClick={() => setEditing(null)} className="p-1 bg-slate-100 text-slate-500 rounded hover:bg-slate-200" title="Batal">
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <h3 className={`text-2xl font-bold ${value[c.key] < 0 ? "text-rose-600" : "text-slate-800"}`}>
                    {formatRupiah(value[c.key])}
                  </h3>
                  {can("adjustBalance") && <button
                    onClick={() => {
                      setEditing(c.key);
                      setEditValue(String(Math.round(value[c.key])));
                    }}
                    className="p-1.5 text-slate-400 hover:text-navy-600 hover:bg-navy-50 rounded-lg transition-colors"
                    title="Cocokkan dengan saldo bank"
                  >
                    <Edit2 size={16} />
                  </button>}
                </div>
              )}
              <p className="text-[10px] text-slate-400 mt-1">
                {value[c.key] < 0 ? "Saldo minus: ada pengeluaran melebihi dana pos ini" : c.hint}
              </p>
              {c.key === "REK2" && coverable > 0 && (
                <div className="mt-2 rounded-lg bg-amber-50 border border-amber-200 p-2 text-[10px] text-amber-800 leading-snug">
                  <p>
                    Rek Operasional minus {formatRupiah(rek3Deficit)}: biayanya dibayar dari dana DP. Sisa efektif HPP setelah ditutup:{" "}
                    <span className="font-bold font-mono">{formatRupiah(balances.rek2 - coverable)}</span>
                  </p>
                  {can("adjustBalance") && (
                    <button onClick={coverRek3} className="mt-1 px-2 py-1 rounded bg-amber-600 text-white font-bold hover:bg-amber-700">
                      Tutup minus REK3 dari REK2
                    </button>
                  )}
                </div>
              )}
              {pendingNet(c.key) !== 0 && (
                <p className="text-[10px] font-semibold text-indigo-600 mt-1">
                  Arahan belum ditransfer: {pendingNet(c.key) > 0 ? "+" : "-"}
                  {formatRupiah(Math.abs(pendingNet(c.key)))}
                </p>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap items-start justify-between gap-3 mt-3">
        {can("adjustBalance") && <OpeningBalance />}
        <p className="text-xs text-slate-500 text-right">
          Total kas di 4 rekening: <span className="font-bold font-mono text-slate-800">{formatRupiah(total)}</span>
        </p>
      </div>
    </div>
  );
}
