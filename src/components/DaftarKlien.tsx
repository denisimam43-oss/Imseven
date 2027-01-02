import React, { useMemo, useState } from "react";
import { Search, X, Archive, ArchiveRestore, Trash2, Wallet, Users } from "lucide-react";
import { useFinance } from "../store/FinanceContext";
import { policyFill, projectPrive, summarizeProject, isHpp, sharesFor, privePctFor, isLegacyProject, isDes2026, policyOrderFor } from "../finance";
import { policyFor } from "../plan";
import { formatRupiah, cn } from "../utils";
import { fmtDay } from "../calendar";
import type { Project } from "../types";
import { uiAlert, uiConfirm } from "../dialog";

type Filter = "AKTIF" | "ONGOING" | "COMPLETED" | "ARCHIVED";

const FILTERS: [Filter, string][] = [
  ["AKTIF", "Aktif"],
  ["ONGOING", "Dikerjakan"],
  ["COMPLETED", "Serah Terima"],
  ["ARCHIVED", "Arsip"],
];

/**
 * Daftar klien: pintu masuk utama. Semua proyek dalam satu tabel yang bisa dicari,
 * klik nama klien untuk melihat rincian, uang masuk, biaya, dan tindakannya.
 */
export function DaftarKlien({ onPayment }: { onPayment: (projectId: string) => void }) {
  const { projects, transactions, supports, archiveProject, projectCascade, deleteProjectCascade, can } = useFinance();
  const [filter, setFilter] = useState<Filter>("AKTIF");
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [confirmIds, setConfirmIds] = useState<string[] | null>(null);

  const hasData = (id: string) =>
    transactions.some((t) => t.projectId === id) ||
    supports.some((s) => s.fromProjectId === id || s.toProjectId === id);

  const matches = (p: Project, f: Filter) => {
    if (f === "ARCHIVED") return !!p.archived;
    if (p.archived) return false;
    if (f === "AKTIF") return true;
    return p.status === f;
  };

  const counts = useMemo(() => {
    const c = {} as Record<Filter, number>;
    for (const [k] of FILTERS) c[k] = projects.filter((p) => matches(p, k)).length;
    return c;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects]);

  const rows = useMemo(() => {
    const q = query.trim().toLowerCase();
    return projects
      .filter((p) => matches(p, filter))
      .filter((p) => !q || p.name.toLowerCase().includes(q))
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((p) => ({ p, s: summarizeProject(p, transactions) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projects, transactions, filter, query]);

  const canBulk = can("archiveProject");
  const allOnPage = rows.length > 0 && rows.every((r) => selected.has(r.p.id));
  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allOnPage ? new Set() : new Set(rows.map((r) => r.p.id)));

  const chosen = projects.filter((p) => selected.has(p.id));

  const bulkArchive = async (archived: boolean) => {
    if (chosen.length === 0) return;
    if (!await uiConfirm(`${archived ? "Arsipkan" : "Pulihkan"} ${chosen.length} proyek terpilih?`)) return;
    chosen.forEach((p) => archiveProject(p.id, archived));
    setSelected(new Set());
    setNote(`${chosen.length} proyek ${archived ? "diarsipkan" : "dipulihkan"}.`);
  };

  const bulkDelete = () => {
    if (chosen.length === 0) return;
    setConfirmIds(chosen.map((p) => p.id));
  };

  const runDelete = (ids: string[]) => {
    let ok = 0;
    const gagal: string[] = [];
    ids.forEach((id) => {
      const p = projects.find((x) => x.id === id);
      const r = deleteProjectCascade(id);
      if (r.ok) ok += 1;
      else gagal.push(`${p?.name ?? id}: ${r.message}`);
    });
    setConfirmIds(null);
    setOpenId(null);
    setSelected(new Set());
    setNote(`${ok} proyek dihapus total.${gagal.length ? ` Gagal: ${gagal.join(" | ")}` : ""}`);
  };

  const open = openId ? projects.find((p) => p.id === openId) : undefined;

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
      <div className="p-6 border-b border-slate-100 space-y-4">
        <div className="flex items-center gap-3">
          <span className="p-2 bg-navy-50 text-navy-700 rounded-xl">
            <Users size={20} />
          </span>
          <div>
            <h3 className="font-bold text-slate-800 text-lg">Daftar Klien</h3>
            <p className="text-xs font-medium text-slate-500">
              Klik nama klien untuk melihat rincian, uang masuk, biaya, dan tindakannya.
            </p>
          </div>
        </div>

        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
          <div className="relative md:w-80">
            <Search size={16} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari nama klien atau proyek"
              className="w-full pl-9 pr-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:ring-1 focus:ring-navy-500"
            />
          </div>
          <div className="flex bg-slate-100 p-1 rounded-xl text-xs font-semibold text-slate-600 overflow-x-auto">
            {FILTERS.map(([key, label]) => (
              <button
                key={key}
                onClick={() => {
                  setFilter(key);
                  setSelected(new Set());
                }}
                className={cn(
                  "px-3 py-1.5 rounded-lg transition-all whitespace-nowrap",
                  filter === key ? "bg-white text-slate-900 shadow-sm font-bold" : "hover:text-slate-900",
                )}
              >
                {label} ({counts[key]})
              </button>
            ))}
          </div>
        </div>

        {canBulk && selected.size > 0 && (
          <div className="flex flex-wrap items-center gap-2 p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs">
            <span className="font-bold text-slate-700">{selected.size} dipilih</span>
            {filter === "ARCHIVED" ? (
              <button onClick={() => bulkArchive(false)} className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-slate-700 inline-flex items-center gap-1">
                <ArchiveRestore size={13} /> Pulihkan
              </button>
            ) : (
              <button onClick={() => bulkArchive(true)} className="px-3 py-1.5 bg-white border border-slate-300 rounded-lg font-bold text-slate-700 inline-flex items-center gap-1">
                <Archive size={13} /> Arsipkan
              </button>
            )}
            {can("deleteProject") && (
              <button onClick={bulkDelete} className="px-3 py-1.5 bg-white border border-rose-300 text-rose-700 rounded-lg font-bold inline-flex items-center gap-1">
                <Trash2 size={13} /> Hapus total
              </button>
            )}
            <button onClick={() => setSelected(new Set())} className="ml-auto text-slate-500 font-semibold">
              Batal pilih
            </button>
          </div>
        )}
        {note && (
          <div className="p-3 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex justify-between gap-3">
            <span>{note}</span>
            <button onClick={() => setNote(null)} className="font-bold">Tutup</button>
          </div>
        )}
      </div>

      {rows.length === 0 ? (
        <div className="p-10 text-center text-sm text-slate-500">
          {query ? "Tidak ada klien yang cocok dengan pencarian." : "Belum ada proyek di kelompok ini."}
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-[10px] uppercase tracking-wider text-slate-500 bg-slate-50 border-b border-slate-100">
                {canBulk && (
                  <th className="p-3 w-10">
                    <input type="checkbox" checked={allOnPage} onChange={toggleAll} aria-label="Pilih semua" />
                  </th>
                )}
                <th className="p-3 text-left">Klien / Proyek</th>
                <th className="p-3 text-right">Nilai kontrak</th>
                <th className="p-3 text-right">Diterima</th>
                <th className="p-3 text-right">Sisa tagihan</th>
                <th className="p-3 text-left">Status</th>
                <th className="p-3 text-right">Transaksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map(({ p, s }) => (
                <tr key={p.id} className="hover:bg-slate-50">
                  {canBulk && (
                    <td className="p-3">
                      <input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Pilih ${p.name}`} />
                    </td>
                  )}
                  <td className="p-3">
                    <button onClick={() => setOpenId(p.id)} className="font-bold text-navy-700 hover:underline text-left">
                      {p.name}
                    </button>
                    <div className="text-[10px] text-slate-400">Dibuat {fmtDay(new Date(p.createdAt))}</div>
                  </td>
                  <td className="p-3 text-right font-mono">{formatRupiah(p.totalValue)}</td>
                  <td className="p-3 text-right font-mono text-emerald-700">{formatRupiah(s.received)}</td>
                  <td className="p-3 text-right font-mono text-blue-700">{formatRupiah(s.outstanding)}</td>
                  <td className="p-3">
                    <span
                      className={cn(
                        "px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider",
                        p.archived
                          ? "bg-slate-200 text-slate-600"
                          : p.status === "COMPLETED"
                            ? "bg-emerald-100 text-emerald-800"
                            : "bg-amber-100 text-amber-800",
                      )}
                    >
                      {p.archived ? "Arsip" : p.status === "COMPLETED" ? "Serah terima" : "Dikerjakan"}
                    </span>
                  </td>
                  <td className="p-3 text-right text-slate-500">{transactions.filter((t) => t.projectId === p.id).length}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {open && (
        <Detail
          project={open}
          onClose={() => setOpenId(null)}
          onPayment={(id) => {
            setOpenId(null);
            onPayment(id);
          }}
          onChanged={(msg) => {
            setOpenId(null);
            setNote(msg);
          }}
          onRequestDelete={(id) => setConfirmIds([id])}
        />
      )}

      {confirmIds && (
        <ConfirmDelete ids={confirmIds} onCancel={() => setConfirmIds(null)} onConfirm={() => runDelete(confirmIds)} />
      )}
    </div>
  );
}

function Detail({
  project,
  onClose,
  onPayment,
  onChanged,
  onRequestDelete,
}: {
  project: Project;
  onClose: () => void;
  onPayment: (id: string) => void;
  onChanged: (msg: string) => void;
  onRequestDelete: (id: string) => void;
}) {
  const { transactions, supports, archiveProject, can, settings, migrateProjectPolicy } = useFinance();
  const s = summarizeProject(project, transactions);
  const legacy = isLegacyProject(project, settings.policyV2From);
  const pol = policyFor(project, settings);
  const fill = pol ? policyFill(project.totalValue, sharesFor(project, settings.shares), pol, s.received) : undefined;
  const bahanTarget = fill?.find((b) => b.key === "BAHAN")?.amount ?? 0;
  const hppSpent = transactions.filter((t) => t.projectId === project.id && isHpp(t)).reduce((a, t) => a + t.amount, 0);
  const releaseOk = hppSpent >= bahanTarget;
  const prive = fill ? projectPrive(project, transactions, sharesFor(project, settings.shares), privePctFor(project, settings), fill, !!pol?.handedOver) : undefined;
  const rek3FromDp = (fill ?? [])
    .filter((b) => b.account === "REK3" && b.stage === "DP")
    .reduce((a, b) => a + b.filled, 0);
  const tx = transactions
    .filter((t) => t.projectId === project.id)
    .sort((a, b) => b.date - a.date);
  const linked = supports.some((x) => x.fromProjectId === project.id || x.toProjectId === project.id);
  const hasData = tx.length > 0 || linked;
  const pl = project.plan;

  const Item = ({ label, value, cls }: { label: string; value: string; cls?: string }) => (
    <div className="p-3 bg-slate-50 rounded-xl border border-slate-100">
      <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">{label}</p>
      <p className={cn("font-mono font-bold text-sm mt-0.5", cls)}>{value}</p>
    </div>
  );

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex items-start justify-center p-4 backdrop-blur-sm overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-2xl shadow-2xl border border-slate-200 my-8 overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-start bg-slate-50">
          <div>
            <h4 className="font-bold text-slate-800 text-lg">{project.name}</h4>
            <p className="text-xs text-slate-500">
              {project.archived ? "Diarsipkan" : project.status === "COMPLETED" ? "Sudah serah terima" : "Sedang dikerjakan"}
              {project.completedAt ? ` · BAST ${fmtDay(new Date(project.completedAt))}` : ""}
            </p>
          </div>
          <button onClick={onClose} className="p-1 text-slate-400 hover:text-slate-700" aria-label="Tutup">
            <X size={18} />
          </button>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            <Item label="Nilai kontrak" value={formatRupiah(project.totalValue)} />
            <Item label="Sudah diterima" value={formatRupiah(s.received)} cls="text-emerald-700" />
            <Item label="Sisa tagihan" value={formatRupiah(s.outstanding)} cls="text-blue-700" />
            <Item label="HPP tercatat" value={formatRupiah(s.hpp)} />
            <Item label="Total biaya" value={formatRupiah(s.totalCost)} />
            <Item
              label={s.recognized ? "Laba proyek" : "Estimasi laba"}
              value={formatRupiah(s.recognized ? s.profit : s.estimatedProfit)}
              cls={(s.recognized ? s.profit : s.estimatedProfit) < 0 ? "text-rose-600" : undefined}
            />
          </div>

          {pl && (
            <div className="text-xs text-slate-600 space-y-1 p-3 bg-indigo-50 border border-indigo-100 rounded-xl">
              <div className="flex justify-between"><span>Produksi</span><b>{fmtDay(new Date(pl.productionStart))} – {fmtDay(new Date(pl.productionEnd))}</b></div>
              <div className="flex justify-between"><span>Serah terima (BAST)</span><b>{fmtDay(new Date(pl.handover))}</b></div>
            </div>
          )}
          {fill && (
            <div className="p-3 border border-slate-200 rounded-xl text-xs">
              <div className="flex items-center justify-between gap-2 mb-2">
                <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                  Alokasi DP dan pelunasan{" "}
                  <span className="normal-case tracking-normal font-semibold text-slate-400">
                    · {legacy ? "kebijakan lama" : pol?.order === "V3" ? "kebijakan Des 2026 · seluruh HPP dari DP" : settings.policyV2From ? "kebijakan Des 2026" : "kebijakan berlaku"}
                  </span>
                </p>
                {!legacy && !!settings.policyV3From && policyOrderFor(project, settings) === "V2" && can("adjustBudget") && project.status !== "COMPLETED" && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (
                        !(await uiConfirm(
                          `Pindahkan ${project.name} ke V3 (seluruh HPP 53% dari DP)?\n\nDP 60% = bahan 43 + labour 10 + prive 7; pelunasan 40% = ops ${settings.shares.ops} + biaya tetap ${settings.shares.expense} + kontingensi ${settings.shares.kontingensi} + profit ${settings.shares.profit}. Bila pembagian DP yang sudah tercatat berbeda, aplikasi membuat satu arahan transfer koreksi.`,
                        ))
                      )
                        return;
                      const res = migrateProjectPolicy(project.id);
                      await uiAlert(res.message);
                    }}
                    className="shrink-0 px-2.5 py-1 border border-emerald-200 bg-emerald-50 rounded-lg text-[11px] font-bold text-emerald-800 hover:bg-emerald-100"
                  >
                    Pindah ke V3
                  </button>
                )}
                {legacy && can("adjustBudget") && project.status !== "COMPLETED" && (
                  <button
                    type="button"
                    onClick={async () => {
                      const sh = settings.shares;
                      if (
                        !(await uiConfirm(
                          `Pindahkan ${project.name} ke kebijakan Des 2026?\n\nPorsi menjadi bahan ${sh.bahan}, labour ${sh.labour}, ops ${sh.ops}, prive ${sh.prive}, biaya tetap ${sh.expense}, kontingensi ${sh.kontingensi}, profit ${sh.profit}. Bila pembagian DP yang sudah tercatat berbeda, aplikasi membuat satu arahan transfer koreksi.`,
                        ))
                      )
                        return;
                      const res = migrateProjectPolicy(project.id);
                      await uiAlert(res.message);
                    }}
                    className="shrink-0 px-2.5 py-1 border border-indigo-200 bg-indigo-50 rounded-lg text-[11px] font-bold text-indigo-700 hover:bg-indigo-100"
                  >
                    Pindah ke kebijakan Des 2026
                  </button>
                )}
              </div>
              <div className="space-y-1">
                {fill.map((b) => (
                  <div key={b.key} className="flex justify-between gap-3">
                    <span className="text-slate-600">
                      {b.label} <span className="text-slate-400">({b.stage === "DP" ? "dari DP" : "dari pelunasan"})</span>
                    </span>
                    <span className="font-mono">
                      {formatRupiah(b.key === "PROFIT" && !pol?.handedOver ? 0 : b.filled)} / {formatRupiah(b.amount)}
                    </span>
                  </div>
                ))}
              </div>
              <p className="text-[11px] text-slate-500 mt-2">
                Profit ditahan sampai serah terima. HPP terbeli {formatRupiah(hppSpent)} dari target bahan {formatRupiah(bahanTarget)}.
              </p>
              {rek3FromDp > 0 && !releaseOk && !isDes2026(pol?.order) && (
                <p className="text-[11px] text-amber-700 font-semibold mt-1">
                  Petty cash, dana expense, dan prive di muka belum boleh dipakai: bahan proyek ini belum terbeli penuh dengan bukti.
                </p>
              )}
              {prive && prive.total > 0 && (
                <div className="mt-3 pt-2 border-t border-slate-100 space-y-1">
                  <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">Prive proyek ({privePctFor(project, settings)}% kontrak)</p>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-600">Dari DP</span>
                    <span className="font-mono">{formatRupiah(prive.dpAvailable)} / {formatRupiah(prive.dpTarget)}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-600">Dari profit (setelah serah terima)</span>
                    <span className="font-mono">{formatRupiah(prive.lunasAvailable)} / {formatRupiah(prive.lunasTarget)}</span>
                  </div>
                  <div className="flex justify-between gap-3">
                    <span className="text-slate-600">Sudah diambil</span>
                    <span className="font-mono">{formatRupiah(prive.taken)}</span>
                  </div>
                  <div className="flex justify-between gap-3 font-semibold">
                    <span className="text-slate-700">Boleh diambil sekarang</span>
                    <span className="font-mono">{formatRupiah(releaseOk ? prive.remaining : Math.max(0, prive.lunasAvailable - prive.taken))}</span>
                  </div>
                  {prive.taken > prive.dpAvailable + prive.lunasAvailable && (
                    <p className="text-[11px] text-rose-600 font-semibold">
                      Prive proyek ini melebihi hak yang sudah terbuka sebesar {formatRupiah(prive.taken - prive.dpAvailable - prive.lunasAvailable)}.
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {project.clientNotes && <p className="text-xs text-slate-600">Catatan: {project.clientNotes}</p>}

          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-500 font-bold mb-2">Riwayat transaksi ({tx.length})</p>
            {tx.length === 0 ? (
              <p className="text-xs text-slate-400">Belum ada transaksi di proyek ini.</p>
            ) : (
              <ul className="divide-y divide-slate-100 border border-slate-100 rounded-xl max-h-64 overflow-y-auto">
                {tx.map((t) => (
                  <li key={t.id} className={cn("p-3 flex justify-between gap-3 text-xs", t.voided && "opacity-50 line-through")}>
                    <div>
                      <p className="font-semibold text-slate-800">{t.description}</p>
                      <p className="text-slate-400">{fmtDay(new Date(t.date))}{t.voided ? " · dibatalkan" : ""}</p>
                    </div>
                    <span className={cn("font-mono font-bold", t.type === "INCOME" ? "text-emerald-700" : "text-slate-700")}>
                      {t.type === "INCOME" ? "+" : t.type === "EXPENSE" ? "-" : ""}
                      {formatRupiah(t.amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100">
            {!project.archived && (
              <button onClick={() => onPayment(project.id)} className="px-4 py-2 bg-navy-600 hover:bg-navy-700 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5">
                <Wallet size={14} /> Terima Bayar
              </button>
            )}
            {can("archiveProject") && (
              <button
                onClick={() => {
                  archiveProject(project.id, !project.archived);
                  onChanged(project.archived ? `"${project.name}" dipulihkan dari arsip.` : `"${project.name}" diarsipkan.`);
                }}
                className="px-4 py-2 bg-white border border-slate-300 text-slate-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                {project.archived ? <ArchiveRestore size={14} /> : <Archive size={14} />}
                {project.archived ? "Pulihkan dari arsip" : "Arsipkan"}
              </button>
            )}
            {can("deleteProject") && (
              <button
                onClick={() => onRequestDelete(project.id)}
                className="px-4 py-2 bg-white border border-rose-300 text-rose-700 rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Trash2 size={14} /> Hapus total
              </button>
            )}
          </div>
          {can("deleteProject") && hasData && (
            <p className="text-[11px] text-slate-500">
              Hapus total ikut menghapus semua transaksi dan talangan proyek ini, sehingga saldo rekening berubah. Kalau
              hanya ingin menyembunyikan, pakai Arsipkan.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

function ConfirmDelete({ ids, onCancel, onConfirm }: { ids: string[]; onCancel: () => void; onConfirm: () => void }) {
  const { projects, projectCascade } = useFinance();
  const [text, setText] = useState("");
  const items = ids.map((id) => ({ p: projects.find((x) => x.id === id), c: projectCascade(id) })).filter((x) => x.p);
  const tx = items.reduce((a, x) => a + x.c.txCount, 0);
  const sup = items.reduce((a, x) => a + x.c.supportCount, 0);
  const masuk = items.reduce((a, x) => a + x.c.income, 0);
  const keluar = items.reduce((a, x) => a + x.c.expense, 0);
  const ready = text.trim().toUpperCase() === "HAPUS";
  return (
    <div className="fixed inset-0 bg-slate-900/60 z-[60] flex items-start justify-center p-4 overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-rose-200 my-8 overflow-hidden">
        <div className="px-6 py-4 bg-rose-50 border-b border-rose-100">
          <h4 className="font-bold text-rose-800">Hapus total {items.length} proyek?</h4>
        </div>
        <div className="p-6 space-y-4 text-sm">
          <ul className="text-xs text-slate-700 list-disc pl-5 space-y-0.5 max-h-32 overflow-y-auto">
            {items.map((x) => (
              <li key={x.p!.id}>{x.p!.name}</li>
            ))}
          </ul>
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
            <div className="flex justify-between"><span>Transaksi ikut terhapus</span><b>{tx}</b></div>
            <div className="flex justify-between"><span>Talangan ikut terhapus</span><b>{sup}</b></div>
            <div className="flex justify-between"><span>Uang masuk terhapus</span><b className="font-mono">{formatRupiah(masuk)}</b></div>
            <div className="flex justify-between"><span>Pengeluaran terhapus</span><b className="font-mono">{formatRupiah(keluar)}</b></div>
          </div>
          <p className="text-xs text-rose-700">
            Saldo rekening akan berubah dan tindakan ini tidak bisa dibatalkan dari aplikasi. Samakan saldo bank lewat Saldo
            Pembukaan setelahnya.
          </p>
          <label className="block text-xs font-bold text-slate-600">
            Ketik HAPUS untuk melanjutkan
            <input
              autoFocus
              value={text}
              onChange={(e) => setText(e.target.value)}
              autoCapitalize="characters"
              className="mt-1 w-full px-3 py-2 border border-slate-300 rounded-xl text-sm font-mono"
              placeholder="HAPUS"
            />
          </label>
          <div className="flex justify-end gap-2">
            <button onClick={onCancel} className="px-4 py-2 bg-white border border-slate-300 rounded-xl text-xs font-bold text-slate-700">
              Batal
            </button>
            <button
              disabled={!ready}
              onClick={onConfirm}
              className="px-4 py-2 bg-rose-600 text-white rounded-xl text-xs font-bold disabled:opacity-40 disabled:cursor-not-allowed"
            >
              Hapus total
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
