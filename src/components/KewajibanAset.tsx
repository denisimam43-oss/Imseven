import React, { useMemo, useState } from "react";
import { Scale, Landmark, Wrench, Trash2, Plus, AlertTriangle, ShieldCheck } from "lucide-react";
import { useFinance } from "../store/FinanceContext";
import {
  ASSET_CATEGORY_LABEL,
  ASSET_DEFAULT_LIFE_MONTHS,
  AssetCategory,
  LIABILITY_KIND_LABEL,
  LiabilityKind,
  DEFAULT_SETTINGS,
} from "../types";
import { isRealExpense, isRealIncome } from "../finance";
import { priveRights } from "../plan";
import { isOfficeOpexCategory, isPriveCategory } from "../categories";
import { inPeriod, periodOfTs } from "../calendar";
import {
  accumulatedDepreciation,
  bookValue,
  computeCashResilience,
  computeFullBalanceSheet,
  summarizeAssets,
  summarizeLiabilities,
} from "../ledger";
import { cn, formatRupiah, fromDateInput, toDateInput } from "../utils";
import { uiConfirm, uiPrompt } from "../dialog";

function Row({ label, value, bold, hint }: { label: string; value: number; bold?: boolean; hint?: string }) {
  return (
    <div className={cn("flex justify-between items-baseline py-1.5", bold && "border-t border-slate-200 pt-2.5 mt-1")}>
      <span className={cn("text-xs", bold ? "font-bold text-slate-800" : "text-slate-600")}>
        {label}
        {hint && <span className="block text-[10px] text-slate-400 font-normal">{hint}</span>}
      </span>
      <span className={cn("font-mono text-sm", bold ? "font-bold" : "font-semibold", value < 0 ? "text-rose-600" : "text-slate-800")}>
        {formatRupiah(value)}
      </span>
    </div>
  );
}

const inputCls =
  "w-full border border-slate-200 rounded-lg px-3 py-2 text-sm bg-white focus:outline-none focus:ring-2 focus:ring-slate-300";

const toNum = (v: string) => {
  const n = Number(String(v).replace(/[^0-9.-]/g, ""));
  return Number.isFinite(n) ? n : 0;
};

export function KewajibanAset() {
  const {
    projects,
    transactions,
    liabilities,
    fixedAssets,
    settings,
    updateSettings,
    can,
    addLiability,
    updateLiability,
    payLiability,
    deleteLiability,
    addFixedAsset,
    deleteFixedAsset,
  } = useFinance();

  const now = Date.now();
  const sheet = useMemo(
    () => computeFullBalanceSheet(projects, transactions, liabilities, fixedAssets, now),
    [projects, transactions, liabilities, fixedAssets, now],
  );
  const resilience = useMemo(
    () => computeCashResilience(transactions, settings, liabilities),
    [transactions, settings, liabilities],
  );
  const liabSum = useMemo(() => summarizeLiabilities(liabilities), [liabilities]);
  const assetSum = useMemo(() => summarizeAssets(fixedAssets, now), [fixedAssets, now]);

  // form kewajiban
  const [lName, setLName] = useState("");
  const [lKind, setLKind] = useState<LiabilityKind>("SUPPLIER");
  const [lOut, setLOut] = useState("");
  const [lMonthly, setLMonthly] = useState("");
  const [lInFixed, setLInFixed] = useState(false);

  // form aset
  const [aName, setAName] = useState("");
  const [aCat, setACat] = useState<AssetCategory>("PERALATAN");
  const [aDate, setADate] = useState(toDateInput());
  const [aCost, setACost] = useState("");
  const [aLife, setALife] = useState(String(ASSET_DEFAULT_LIFE_MONTHS.PERALATAN));
  const [aSalvage, setASalvage] = useState("0");
  const [aEst, setAEst] = useState(true);

  const submitLiability = (e: React.FormEvent) => {
    e.preventDefault();
    if (!lName.trim() || toNum(lOut) <= 0) return;
    addLiability({
      name: lName.trim(),
      kind: lKind,
      outstanding: toNum(lOut),
      monthlyPayment: toNum(lMonthly),
      inFixedExpense: lInFixed,
    });
    setLName("");
    setLOut("");
    setLMonthly("");
    setLInFixed(false);
  };

  const submitAsset = (e: React.FormEvent) => {
    e.preventDefault();
    if (!aName.trim() || toNum(aCost) <= 0) return;
    addFixedAsset({
      name: aName.trim(),
      category: aCat,
      purchaseDate: fromDateInput(aDate),
      cost: toNum(aCost),
      usefulLifeMonths: toNum(aLife),
      salvageValue: toNum(aSalvage),
      estimated: aEst,
    });
    setAName("");
    setACost("");
    setASalvage("0");
  };

  const statusStyle =
    resilience.status === "AMAN"
      ? "bg-emerald-50 text-emerald-700 border-emerald-200"
      : resilience.status === "TIPIS"
        ? "bg-amber-50 text-amber-700 border-amber-200"
        : "bg-rose-50 text-rose-700 border-rose-200";

  return (
    <div className="space-y-6 mb-8">
      {/* NERACA LENGKAP */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <h3 className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-1">
          <Scale size={16} /> Neraca lengkap (Aset = Kewajiban + Ekuitas)
        </h3>
        {(!sheet.hasLiabilityData || !sheet.hasAssetData) && (
          <p className="flex gap-2 items-start text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded-lg p-2 mb-3">
            <AlertTriangle size={14} className="shrink-0 mt-0.5" />
            Data belum lengkap
            {!sheet.hasLiabilityData && " (kewajiban belum diisi)"}
            {!sheet.hasAssetData && " (aset tetap belum diisi)"}. Ekuitas di bawah baru perkiraan sementara.
          </p>
        )}
        <div className="grid md:grid-cols-2 gap-6">
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400 mb-1">Aset</p>
            <Row label="Kas & rekening" value={sheet.cash} />
            <Row label="Piutang klien" value={sheet.receivables} />
            <Row label="Proyek dalam pengerjaan" value={sheet.wip} />
            <Row label="Aset tetap (nilai buku)" value={sheet.fixedAssets} />
            <Row label="Total aset" value={sheet.totalAssets} bold />
          </div>
          <div>
            <p className="text-[11px] font-bold uppercase text-slate-400 mb-1">Kewajiban & Ekuitas</p>
            <Row label="Uang muka pelanggan" value={sheet.customerAdvances} hint="Uang klien proyek yang belum diserahkan" />
            <Row label="Kewajiban terdaftar" value={sheet.registeredLiabilities} hint="Supplier, refund, kredit, investor, legal" />
            <Row label="Total kewajiban" value={sheet.totalLiabilities} bold />
            <Row label="Ekuitas (aset − kewajiban)" value={sheet.equity} bold />
          </div>
        </div>
      </section>

      {/* KETAHANAN KAS */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h3 className="flex items-center gap-2 font-bold text-slate-900 text-sm">
            <ShieldCheck size={16} /> Ketahanan kas (dana darurat)
          </h3>
          <span className={cn("text-[11px] font-bold px-2 py-1 rounded-full border", statusStyle)}>{resilience.status}</span>
        </div>
        <Row label="Kas bebas (Transit + Operasional + Profit)" value={resilience.freeCash} hint="Di luar Blu · HPP Proyek yang dikunci untuk HPP proyek" />
        <Row label="Kebutuhan tetap / bulan" value={resilience.monthlyNeed} hint="Biaya tetap + operasional + cicilan yang belum masuk biaya tetap" />
        <div className="flex justify-between items-baseline py-1.5">
          <span className="text-xs text-slate-600">Bertahan tanpa proyek baru</span>
          <span className="font-mono text-sm font-bold">{resilience.runwayMonths.toFixed(1)} bulan</span>
        </div>
        <div className="flex justify-between items-center py-1.5 gap-3">
          <span className="text-xs text-slate-600">Target dana darurat (bulan)</span>
          <input
            type="number"
            min={0}
            step={0.5}
            value={settings.emergencyMonths ?? 1}
            disabled={!can("editSettings")}
            title={can("editSettings") ? undefined : "Hanya Owner yang dapat mengubah target"}
            onChange={(e) => updateSettings({ emergencyMonths: Math.max(0, Number(e.target.value) || 0) })}
            className="w-20 border border-slate-200 rounded-lg px-2 py-1 text-sm text-right disabled:bg-slate-50 disabled:text-slate-400"
          />
        </div>
        <Row label="Target dana darurat" value={resilience.targetAmount} />
        <Row label="Kekurangan terhadap target" value={resilience.gap} bold />
      </section>

      {/* KEBIJAKAN DP & PRIVE */}
      <PolicyCard />

      {/* KEWAJIBAN */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <h3 className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-3">
          <Landmark size={16} /> Daftar kewajiban
        </h3>
        {can("manageLedger") && (
        <form onSubmit={submitLiability} className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-4">
          <input className={cn(inputCls, "col-span-2")} placeholder="Nama (mis. Investor A)" value={lName} onChange={(e) => setLName(e.target.value)} />
          <select className={inputCls} value={lKind} onChange={(e) => setLKind(e.target.value as LiabilityKind)}>
            {(Object.keys(LIABILITY_KIND_LABEL) as LiabilityKind[]).map((k) => (
              <option key={k} value={k}>{LIABILITY_KIND_LABEL[k]}</option>
            ))}
          </select>
          <input className={inputCls} inputMode="numeric" placeholder="Sisa (Rp)" value={lOut} onChange={(e) => setLOut(e.target.value)} />
          <input className={inputCls} inputMode="numeric" placeholder="Bayar/bulan" value={lMonthly} onChange={(e) => setLMonthly(e.target.value)} />
          <button type="submit" className="flex items-center justify-center gap-1 bg-slate-900 text-white rounded-lg text-xs font-bold px-3 py-2">
            <Plus size={14} /> Tambah
          </button>
          <label className="col-span-2 md:col-span-6 flex items-center gap-2 text-[11px] text-slate-500">
            <input type="checkbox" checked={lInFixed} onChange={(e) => setLInFixed(e.target.checked)} />
            Cicilan bulanan ini sudah termasuk di "biaya tetap" pada pengaturan
          </label>
        </form>
        )}

        {liabilities.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada kewajiban. Isi investor, supplier, refund klien, kredit kendaraan, dan kontrak legal.</p>
        ) : (
          <div className="space-y-2">
            {liabilities.map((l) => (
              <div key={l.id} className={cn("border border-slate-100 rounded-xl p-3", l.settled && "opacity-50")}>
                <div className="flex justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{l.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {LIABILITY_KIND_LABEL[l.kind]}
                      {l.monthlyPayment > 0 && ` · ${formatRupiah(l.monthlyPayment)}/bulan`}
                      {l.settled && " · lunas"}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-bold">{formatRupiah(l.outstanding)}</p>
                </div>
                <div className="flex gap-3 mt-2 text-[11px] font-bold">
                  {can("manageLedger") && (
                  <button
                    className="text-emerald-700"
                    onClick={async () => {
                      const v = await uiPrompt("Jumlah pokok yang dibayar (Rp). Catat uang keluarnya terpisah di Pengeluaran.");
                      if (v) payLiability(l.id, toNum(v));
                    }}
                  >
                    Kurangi sisa
                  </button>
                  )}
                  {can("manageLedger") && (
                  <button
                    className="text-slate-600"
                    onClick={async () => {
                      const v = await uiPrompt("Sisa kewajiban baru (Rp)", String(l.outstanding));
                      if (v !== null && v !== "") {
                        const n = toNum(v);
                        updateLiability(l.id, { outstanding: n, settled: n === 0 });
                      }
                    }}
                  >
                    Ubah sisa
                  </button>
                  )}
                  {can("deleteLedger") && (
                  <button
                    className="text-rose-600 ml-auto flex items-center gap-1"
                    onClick={async () => await uiConfirm(`Hapus "${l.name}"?`) && deleteLiability(l.id)}
                  >
                    <Trash2 size={12} /> Hapus
                  </button>
                  )}
                </div>
              </div>
            ))}
            <div className="text-xs text-slate-500 pt-2">
              Total sisa {formatRupiah(liabSum.total)} · cicilan rutin {formatRupiah(liabSum.monthlyTotal)}/bulan
              {liabSum.monthlyExtra > 0 && ` (${formatRupiah(liabSum.monthlyExtra)} belum masuk biaya tetap)`}
            </div>
          </div>
        )}
      </section>

      {/* ASET TETAP */}
      <section className="bg-white border border-slate-200 rounded-2xl p-5">
        <h3 className="flex items-center gap-2 font-bold text-slate-900 text-sm mb-3">
          <Wrench size={16} /> Aset tetap & penyusutan
        </h3>
        {can("manageLedger") && (
        <form onSubmit={submitAsset} className="grid grid-cols-2 md:grid-cols-6 gap-2 mb-4">
          <input className={cn(inputCls, "col-span-2")} placeholder="Nama aset (mis. Mesin CNC)" value={aName} onChange={(e) => setAName(e.target.value)} />
          <select
            className={inputCls}
            value={aCat}
            onChange={(e) => {
              const c = e.target.value as AssetCategory;
              setACat(c);
              setALife(String(ASSET_DEFAULT_LIFE_MONTHS[c]));
            }}
          >
            {(Object.keys(ASSET_CATEGORY_LABEL) as AssetCategory[]).map((k) => (
              <option key={k} value={k}>{ASSET_CATEGORY_LABEL[k]}</option>
            ))}
          </select>
          <input type="date" className={inputCls} value={aDate} onChange={(e) => setADate(e.target.value)} />
          <input className={inputCls} inputMode="numeric" placeholder="Harga beli (Rp)" value={aCost} onChange={(e) => setACost(e.target.value)} />
          <button type="submit" className="flex items-center justify-center gap-1 bg-slate-900 text-white rounded-lg text-xs font-bold px-3 py-2">
            <Plus size={14} /> Tambah
          </button>
          <input className={inputCls} inputMode="numeric" placeholder="Umur (bulan)" value={aLife} onChange={(e) => setALife(e.target.value)} />
          <input className={inputCls} inputMode="numeric" placeholder="Nilai sisa (Rp)" value={aSalvage} onChange={(e) => setASalvage(e.target.value)} />
          <label className="col-span-2 flex items-center gap-2 text-[11px] text-slate-500">
            <input type="checkbox" checked={aEst} onChange={(e) => setAEst(e.target.checked)} />
            Harga masih perkiraan
          </label>
        </form>
        )}
        <p className="text-[10px] text-slate-400 mb-3">
          Umur ekonomis hanya usulan akuntansi (garis lurus), bukan ketentuan pajak. Penyusutan bukan uang keluar.
        </p>

        {fixedAssets.length === 0 ? (
          <p className="text-xs text-slate-400">Belum ada aset tetap. Mulai dari kendaraan, mesin, dan peralatan workshop.</p>
        ) : (
          <div className="space-y-2">
            {fixedAssets.map((a) => (
              <div key={a.id} className="border border-slate-100 rounded-xl p-3">
                <div className="flex justify-between gap-2">
                  <div>
                    <p className="text-sm font-semibold text-slate-800">{a.name}</p>
                    <p className="text-[11px] text-slate-400">
                      {ASSET_CATEGORY_LABEL[a.category]} · beli {formatRupiah(a.cost)}
                      {a.estimated && " (perkiraan)"} · susut {formatRupiah(accumulatedDepreciation(a, now))}
                    </p>
                  </div>
                  <p className="font-mono text-sm font-bold">{formatRupiah(bookValue(a, now))}</p>
                </div>
                {can("deleteLedger") && (
                  <button
                    className="text-rose-600 text-[11px] font-bold flex items-center gap-1 mt-2"
                    onClick={async () => await uiConfirm(`Hapus "${a.name}"?`) && deleteFixedAsset(a.id)}
                  >
                    <Trash2 size={12} /> Hapus
                  </button>
                )}
              </div>
            ))}
            <div className="text-xs text-slate-500 pt-2">
              Nilai buku {formatRupiah(assetSum.book)} · penyusutan {formatRupiah(assetSum.monthlyDepreciation)}/bulan
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function PolicyCard() {
  const { settings, updateSettings, can, transactions, projects } = useFinance();
  const sh = settings.shares;
  const d = DEFAULT_SETTINGS.shares;
  const rek3 = sh.ops + sh.kontingensi + sh.prive + sh.expense;
  const matches = (Object.keys(d) as (keyof typeof d)[]).every((k) => sh[k] === d[k]);
  const period = periodOfTs(Date.now());
  const inP = transactions.filter((t) => !t.voided && inPeriod(period, t.date));
  const omset = inP.filter(isRealIncome).reduce((a, t) => a + t.amount, 0);
  const priveTaken = inP.filter((t) => isRealExpense(t) && isPriveCategory(t.expenseCategory)).reduce((a, t) => a + t.amount, 0);
  const office = inP.filter((t) => isRealExpense(t) && isOfficeOpexCategory(t.expenseCategory)).reduce((a, t) => a + t.amount, 0);
  const rights = priveRights(projects, transactions, settings);
  const hakTerbuka = rights.reduce((a, r) => a + r.open, 0);
  const sudahDiambil = rights.reduce((a, r) => a + r.taken, 0);
  const bolehDiambil = rights.reduce((a, r) => a + r.remaining, 0);
  const menungguBahan = rights.reduce((a, r) => a + r.waitingBahan, 0);
  const lebih = rights.filter((r) => r.over > 0);
  const tanpaProyek = inP
    .filter((t) => isRealExpense(t) && isPriveCategory(t.expenseCategory) && !t.projectId)
    .reduce((a, t) => a + t.amount, 0);
  const editable = can("editSettings");
  const fields = [
    ["Labour dari DP (% dari total labour, proyek Des 2026 awal)", "dpLabourPct", 50, 0, 100],
    ["Prive per proyek (% nilai kontrak)", "privePct", 7, 0, 30],
    ["Pagu petty cash operasional per bulan (Rp)", "monthlyOffice", 10000000, 0, 10000000000],
  ] as const;

  return (
    <section className="bg-white border border-slate-200 rounded-2xl p-5">
      <h3 className="font-bold text-slate-900 text-sm mb-1">Kebijakan alokasi DP dan prive</h3>
      <p className="text-[11px] text-slate-500 mb-3">
        {settings.policyV2From ? (
          <>
            Kebijakan Des 2026 aktif sejak {new Date(settings.policyV2From).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}.
            {" "}
            {settings.policyV3From ? (
              <>
                Seluruh HPP wajib tersedia dari DP (aktif sejak{" "}
                {new Date(settings.policyV3From).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}).
                DP 60%: bahan {sh.bahan} + labour {sh.labour} + prive {sh.prive}. Pelunasan 40%: operasional {sh.ops}, biaya tetap {sh.expense},
                kontingensi {sh.kontingensi}, lalu profit {sh.profit} ke Bank Jago · Profit (terisi saat serah terima). Proyek Des 2026 yang dibuat
                sebelum tanggal ini tetap memakai pembagian awal (labour DP 5, ops dari DP).
              </>
            ) : (
              <>
                DP: bahan, labour DP, ops/petty, lalu prive. Pelunasan: labour sisa, biaya tetap, kontingensi, lalu profit ke Bank Jago · Profit
                (terisi saat serah terima).
              </>
            )}{" "}
            {settings.policyJan2027From ? (
              <>
                Prinsip Keuangan 2 Januari 2027 diterapkan{" "}
                {new Date(settings.policyJan2027From).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}:
                semua pengeluaran disetujui Owner.{" "}
              </>
            ) : null}
            Sisa bahan saat serah terima masuk kolam kontingensi; prive 7% dari DP boleh langsung dicairkan (perlu persetujuan Owner).
            Proyek yang dibuat sebelum kebijakan Des 2026 tetap memakai kebijakan lama (53/28/19) sampai selesai.
          </>
        ) : (
          <>
            DP: bahan, DP labour, petty cash, dana expense, prive di muka, lalu dana tak terduga. Pelunasan: labour sisa, sisa dana tak terduga,
            lalu profit ke Bank Jago · Profit, yang baru terisi saat serah terima. Prive {settings.privePct ?? 10}% per proyek: {sh.prive}% dari DP,
            sisanya dari profit setelah serah terima.
          </>
        )}{" "}
        Berlaku untuk proyek skema 60/40 dan 30/30/40.
      </p>
      <div className="text-xs text-slate-600 p-3 bg-slate-50 rounded-xl border border-slate-100 mb-3">
        Porsi saat ini: Blu · HPP Proyek {sh.bahan + sh.labour}% · BCA · Operasional {rek3}% (ops/petty {sh.ops}, biaya tetap {sh.expense}, prive {sh.prive}, kontingensi {sh.kontingensi}) · Bank Jago · Profit {sh.profit}%
        {settings.policyV2From && settings.policyV3From && !matches && editable && (
          <button
            type="button"
            onClick={async () => {
              if (
                await uiConfirm(
                  `Terapkan Prinsip Keuangan Seven Interior (2 Januari 2027)?\n\nDP 60%: bahan ${d.bahan} + labour ${d.labour} + prive ${d.prive} (tidak berubah).\nPelunasan 40%: operasional ${d.ops} + biaya tetap ${d.expense} + kontingensi ${d.kontingensi} + profit ${d.profit}.\nBatas persetujuan Owner: semua pengeluaran (Rp0).\nBiaya tetap per bulan: Rp66.349.500; operasional per bulan: Rp9.008.767.\n\nBerlaku untuk semua proyek kebijakan Des 2026 yang masih berjalan, untuk uang pelunasan yang belum dibagi. Bila pelunasan proyek sudah dibagi dengan porsi lama, Arahan menampilkan transfer koreksi kecil antara BCA · Operasional dan Bank Jago · Profit. Proyek kebijakan lama tidak berubah.`,
                )
              )
                updateSettings({
                  shares: { ...d },
                  approvalLimit: 0,
                  monthlyExpense: 66349500,
                  monthlyOffice: 9008767,
                  policyJan2027From: Date.now(),
                });
            }}
            className="mt-2 block bg-emerald-700 text-white rounded-lg text-xs font-bold px-3 py-1.5"
          >
            Terapkan Prinsip Keuangan 2 Januari 2027 (ops {d.ops} · biaya tetap {d.expense} · profit {d.profit})
          </button>
        )}
        {!settings.policyV2From && editable && (
          <button
            type="button"
            onClick={async () => {
              if (
                await uiConfirm(
                  `Terapkan kebijakan Des 2026?\n\nPorsi: bahan ${d.bahan} · labour ${d.labour} · operasional ${d.ops} · prive ${d.prive} · biaya tetap ${d.expense} · kontingensi ${d.kontingensi} · profit ${d.profit}.\n\nBerlaku untuk proyek yang dibuat mulai sekarang. Proyek yang sudah berjalan tetap memakai kebijakan lama sampai selesai.`,
                )
              )
                updateSettings({
                  shares: { ...d },
                  dpLabourPct: 50,
                  privePct: 7,
                  priveReducedPct: 5,
                  priveFullOmset: 300000000,
                  monthlyOffice: 10000000,
                  policyV2From: settings.policyV2From ?? Date.now(),
                });
            }}
            className="mt-2 block bg-slate-900 text-white rounded-lg text-xs font-bold px-3 py-1.5"
          >
            Terapkan kebijakan Des 2026 (HPP {d.bahan + d.labour} · profit {d.profit})
          </button>
        )}
        {matches && settings.policyV2From && !settings.policyV3From && editable && (
          <button
            type="button"
            onClick={async () => {
              if (
                await uiConfirm(
                  `Terapkan aturan "seluruh HPP dari DP"?\n\nDP 60%: bahan ${sh.bahan} + labour ${sh.labour} + prive ${sh.prive} (HPP ${sh.bahan + sh.labour}% tersedia penuh).\nPelunasan 40%: operasional ${sh.ops} + biaya tetap ${sh.expense} + kontingensi ${sh.kontingensi} + profit ${sh.profit}.\n\nBerlaku untuk proyek yang dibuat mulai sekarang. Proyek yang sudah berjalan tidak berubah; proyek lama yang dipindah ke Des 2026 sesudah ini ikut aturan baru.`,
                )
              )
                updateSettings({ policyV3From: Date.now() });
            }}
            className="mt-2 block bg-emerald-700 text-white rounded-lg text-xs font-bold px-3 py-1.5"
          >
            Terapkan: seluruh HPP 53% dari DP
          </button>
        )}
      </div>
      {fields.map(([label, key, def, min, max]) => (
        <div key={key} className="flex justify-between items-center py-1.5 gap-3">
          <span className="text-xs text-slate-600">{label}</span>
          <input
            type="number"
            min={min}
            max={max}
            value={settings[key] ?? def}
            disabled={!editable}
            title={editable ? undefined : "Hanya Owner yang dapat mengubah kebijakan"}
            onChange={(e) => updateSettings({ [key]: Math.min(max, Math.max(min, Number(e.target.value) || 0)) })}
            className="w-32 border border-slate-200 rounded-lg px-2 py-1 text-sm text-right disabled:bg-slate-50 disabled:text-slate-400"
          />
        </div>
      ))}
      <div className="mt-3 pt-3 border-t border-slate-100">
        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold mb-1">Periode {period.key} (cut off 26–25)</p>
        <Row label="Omset masuk periode ini" value={omset} />
        <Row label="Prive dicairkan periode ini" value={priveTaken} />
        <Row label="Petty cash operasional terpakai" value={office} hint={`Pagu ${formatRupiah(settings.monthlyOffice)}`} />
        <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold mt-3 mb-1">Hak prive proyek (semua proyek aktif)</p>
        <Row label="Hak prive terbuka" value={hakTerbuka} hint="% kontrak tiap proyek dan uangnya sudah masuk" />
        <Row label="Prive sudah diambil" value={sudahDiambil} />
        <Row label="Boleh diambil sekarang" value={bolehDiambil} />
        {menungguBahan > 0 && <Row label="Menunggu bahan terbeli penuh" value={menungguBahan} hint="Terbuka setelah belanja bahan proyeknya lengkap" />}
        {lebih.map((r) => (
          <p key={r.project.id} className="flex items-center gap-1 text-[11px] text-rose-600 font-semibold mt-1">
            <AlertTriangle size={12} /> Prive {r.project.name} melebihi hak terbuka {formatRupiah(r.over)}.
          </p>
        ))}
        {tanpaProyek > 0 && (
          <p className="flex items-center gap-1 text-[11px] text-amber-700 font-semibold mt-1">
            <AlertTriangle size={12} /> Prive {formatRupiah(tanpaProyek)} periode ini belum ditautkan ke proyek, jadi tidak bisa dicek terhadap hak.
          </p>
        )}

        {office > settings.monthlyOffice && (
          <p className="flex items-center gap-1 text-[11px] text-amber-700 font-semibold mt-1">
            <AlertTriangle size={12} /> Petty cash melebihi pagu {formatRupiah(office - settings.monthlyOffice)}.
          </p>
        )}
      </div>
    </section>
  );
}
