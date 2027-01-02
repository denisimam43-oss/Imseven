import React, { useEffect, useMemo, useState } from "react";
import { useFinance } from "../store/FinanceContext";
import {
  CATEGORY_LABEL,
  IncomeType,
  LOSS_CAUSE_LABEL,
  LossCause,
  PaymentScheme,
  ProjectCategory,
  RekeningType,
  REKENING_LABEL,
  SCHEME_LABEL,
} from "../types";
import { buildPlan, dpPct, planStatus, policyFor } from "../plan";
import { computePosBalances, posLeftFor } from "../posBalances";
import { fmtDay, periodInfo, periodOfTs } from "../calendar";
import {
  CUSTOM_OPTION,
  DEFAULT_EXPENSE_CATEGORY,
  categoryGroups,
  customCategoryValue,
  isContingencyCategory,
  isHppCategory,
  isOwnerCategory,
  isPriveCategory,
} from "../categories";
import { contingencyAfter } from "../contingency";
import { formatRupiah, fromDateInput, toDateInput } from "../utils";
import { analyzeProject, computeAllocation, isDes2026, isHpp, isRealIncome, outstandingSupportFor, policyFill, sharesFor } from "../finance";
import { useAuth } from "../auth/AuthContext";
import { uiAlert, uiConfirm } from "../dialog";

export type ModalType =
  | "NEW_PROJECT"
  | "NEW_PAYMENT"
  | "NEW_EXPENSE"
  | "NEW_TRANSFER"
  | "NEW_SUPPORT"
  | "NEW_FEE_DESIGN"
  | "CHANGE_PASSWORD";

const inputCls =
  "w-full px-4 py-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:border-navy-500 focus:ring-1 focus:ring-navy-500 text-sm font-medium text-slate-800";
const labelCls = "block text-xs font-bold text-slate-600 mb-1 uppercase tracking-wider";

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {children}
      {hint && <p className="text-[10px] text-slate-400 mt-1">{hint}</p>}
    </div>
  );
}

function AllocationPreview({ split, amount }: { split: Record<"REK2" | "REK3" | "REK4", number>; amount?: number }) {
  const held = amount !== undefined ? Math.round(amount) - (split.REK2 + split.REK3 + split.REK4) : 0;
  return (
    <div className="pl-3 text-[11px] text-slate-600 space-y-0.5">
      {(["REK2", "REK3", "REK4"] as const).map((k) =>
        split[k] > 0 ? (
          <div key={k} className="flex justify-between">
            <span>• {REKENING_LABEL[k]}</span>
            <span className="font-mono">{formatRupiah(split[k])}</span>
          </div>
        ) : null,
      )}
      {held > 0 && (
        <div className="flex justify-between text-amber-700">
          <span>• Profit ditahan di Rekening Transit sampai serah terima</span>
          <span className="font-mono">{formatRupiah(held)}</span>
        </div>
      )}
    </div>
  );
}

const parseNum = (v: string) => Number(String(v).replace(/\D/g, "")) || 0;

export function Modals({
  activeModal,
  close,
  initialProjectId,
}: {
  activeModal: ModalType | null;
  close: () => void;
  initialProjectId?: string;
}) {
  if (!activeModal) return null;
  // key -> form selalu mulai bersih setiap kali modal dibuka
  return (
    <React.Fragment key={activeModal + (initialProjectId || "")}>
      <ModalBody activeModal={activeModal} close={close} initialProjectId={initialProjectId} />
    </React.Fragment>
  );
}

function ModalBody({
  activeModal,
  close,
  initialProjectId,
}: {
  activeModal: ModalType;
  close: () => void;
  initialProjectId?: string;
}) {
  const {
    addProject,
    addExpense,
    addSupport,
    addTransfer,
    receivePayment,
    addFeeDesign,
    activeProjects,
    transactions,
    supports,
    settings,
    debt,
    balances,
    isLocked,
    actor,
  } = useFinance();
  const { changePassword } = useAuth();
  const shares = settings.shares;

  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(toDateInput());
  const [account, setAccount] = useState<RekeningType>("REK2");
  const [toAccount, setToAccount] = useState<RekeningType>("REK2");
  const [category, setCategory] = useState(DEFAULT_EXPENSE_CATEGORY);
  const [customCategory, setCustomCategory] = useState("");
  const [selectedProjectId, setSelectedProjectId] = useState(initialProjectId || "");
  const [lossCause, setLossCause] = useState<LossCause | "">("");

  // Pembayaran
  const [payAmount, setPayAmount] = useState("");
  const [payType, setPayType] = useState<IncomeType>("DP");
  const [allocate, setAllocate] = useState(true);
  const [withDp, setWithDp] = useState(true);
  // Talangan yang dikembalikan dari pelunasan ini: dipilih manual (tidak otomatis)
  const [returnIds, setReturnIds] = useState<string[]>([]);
  // DP/termin ini uangnya sudah terpakai (tidak menambah saldo rekening, tidak dialokasikan)
  const [dpUsedPay, setDpUsedPay] = useState(false);
  // Jatuh tempo pengembalian talangan
  const [dueDate, setDueDate] = useState("");
  // Fee Design
  const [feeAccount, setFeeAccount] = useState<RekeningType>("REK3");

  // Utang project
  const [isDebt, setIsDebt] = useState(false);
  const [estMat, setEstMat] = useState("");
  const [estLab, setEstLab] = useState("");
  const [spentMat, setSpentMat] = useState("");
  const [spentLab, setSpentLab] = useState("");
  const [remainingFund, setRemainingFund] = useState("");
  const [settleDate, setSettleDate] = useState("");

  // Rencana proyek
  const [projCategory, setProjCategory] = useState<ProjectCategory>("REGULER");
  const [scheme, setScheme] = useState<PaymentScheme>("60_40");
  const [handoverDate, setHandoverDate] = useState("");

  // Talangan: sumber "REK4" | "REK3" | id proyek
  const [supportSource, setSupportSource] = useState<string>("REK4");
  const [toProjectId, setToProjectId] = useState(initialProjectId || "");

  // Bukti transaksi (link foto / Google Drive)
  const [evidence, setEvidence] = useState("");

  // Password
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");

  const contractValue = parseNum(value);
  const payNum = parseNum(payAmount);
  const payProject = activeProjects.find((p) => p.id === selectedProjectId);
  const alreadyReceived = useMemo(
    () =>
      payProject
        ? transactions
            .filter((t) => t.projectId === payProject.id && isRealIncome(t))
            .reduce((s, t) => s + t.amount, 0)
        : 0,
    [payProject, transactions],
  );
  const payProjectSupports = payProject ? outstandingSupportFor(supports, payProject.id) : [];
  const returnSum = payProjectSupports.filter((x) => returnIds.includes(x.id)).reduce((a, x) => a + x.amount, 0);
  const payAnalysis = payProject?.isDebtProject
    ? analyzeProject(payProject, transactions, supports, shares, payType === "PELUNASAN" ? returnSum : 0)
    : undefined;

  // Nilai default estimasi utang project dari porsi SOP
  const defMat = Math.round((contractValue * shares.bahan) / 100);
  const defLab = Math.round((contractValue * shares.labour) / 100);
  const estMatNum = estMat === "" ? defMat : parseNum(estMat);
  const estLabNum = estLab === "" ? defLab : parseNum(estLab);
  const debtPreview = (() => {
    if (!isDebt || !contractValue) return null;
    const outstanding = Math.max(0, contractValue - payNum);
    const remM = Math.max(0, estMatNum - parseNum(spentMat));
    const remL = Math.max(0, estLabNum - parseNum(spentLab));
    const need = Math.max(0, remM + remL - parseNum(remainingFund));
    return { outstanding, need, hole: Math.max(0, need - outstanding), cover: outstanding - need };
  })();

  // Talangan
  const supportTarget = activeProjects.find((p) => p.id === toProjectId);
  const supportLender = activeProjects.find((p) => p.id === supportSource);
  const targetAnalysis = supportTarget ? analyzeProject(supportTarget, transactions, supports, shares) : undefined;
  const lenderAnalysis = supportLender ? analyzeProject(supportLender, transactions, supports, shares) : undefined;
  const supportNum = parseNum(value);

  // Tanggal paling awal yang masih boleh diisi (setelah periode yang sudah tutup buku)
  const minDate = useMemo(() => {
    if (!settings.closedThrough) return undefined;
    const [y, m] = settings.closedThrough.split("-").map(Number);
    const end = periodInfo(y, m).end;
    return toDateInput(new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1, 12).getTime());
  }, [settings.closedThrough]);

  // Pratinjau rencana proyek dari tanggal DP
  const planPreview = useMemo(() => {
    if (activeModal !== "NEW_PROJECT" || isDebt || !withDp || !contractValue) return undefined;
    return buildPlan(projCategory, scheme, contractValue, fromDateInput(date), handoverDate ? fromDateInput(handoverDate) : undefined);
  }, [activeModal, isDebt, withDp, contractValue, projCategory, scheme, date, handoverDate]);

  // Terima bayar: isi otomatis tagihan berikutnya sesuai rencana proyek
  const payPlan = payProject ? planStatus(payProject, transactions) : undefined;
  useEffect(() => {
    if (activeModal !== "NEW_PAYMENT" || !payProject) return;
    const next = planStatus(payProject, transactions)?.next;
    if (!next) return;
    setPayType(next.label === "DP" ? "DP" : next.label === "DP 2" || next.label === "Termin 2" ? "TERMIN" : "PELUNASAN");
    setPayAmount(String(next.remaining));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectId]);

  // Proyek utang / DP sudah terpakai: DP atau termin yang dicatat otomatis ditawarkan sebagai "sudah terpakai"
  useEffect(() => {
    if (activeModal !== "NEW_PAYMENT") return;
    setDpUsedPay(!!(payProject && (payProject.isDebtProject || payProject.dpUsed) && payType !== "PELUNASAN" && payType !== "LAINNYA"));
    setReturnIds([]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedProjectId, payType]);

  // Bukti wajib untuk pembayaran klien dan pengeluaran (bisa dimatikan owner saat mengisi data lama)
  const evidenceOk = (): boolean => {
    const v = evidence.trim();
    if (v && !/^https?:\/\//i.test(v)) {
      void uiAlert("Link bukti harus diawali http:// atau https:// (mis. link Google Drive).");
      return false;
    }
    if (settings.requireEvidence && !v) {
      void uiAlert("Link bukti wajib diisi (nota atau bukti transfer). Unggah fotonya ke Google Drive lalu tempel linknya.");
      return false;
    }
    return true;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const ts = fromDateInput(date);
    const usesDate =
      activeModal !== "CHANGE_PASSWORD" && !(activeModal === "NEW_PROJECT" && !isDebt && !withDp);
    if (usesDate && isLocked(ts)) {
      return void uiAlert(
        `Tanggal ${date} masuk periode yang sudah TUTUP BUKU. Catat dengan tanggal di periode berjalan, atau minta owner membuka kembali periode itu.`,
      );
    }

    if (activeModal === "CHANGE_PASSWORD") {
      if (password.length < 8) return void uiAlert("Kata sandi minimal 8 karakter.");
      if (password !== confirmPassword) return void uiAlert("Konfirmasi sandi baru tidak cocok.");
      try {
        await changePassword(password);
      } catch (err) {
        return void uiAlert(err instanceof Error ? err.message : "Gagal mengubah sandi.");
      }
      void uiAlert("Kata sandi berhasil diubah.");
      return close();
    }

    if (activeModal === "NEW_PROJECT") {
      if (!contractValue) return void uiAlert("Nilai kontrak tidak valid.");
      if ((withDp || isDebt) && payNum > 0 && !isDebt && !evidenceOk()) return;
      addProject(
        name,
        contractValue,
        notes || undefined,
        (withDp || isDebt) && payNum > 0
          ? {
              amount: payNum,
              date: ts,
              incomeType: "DP",
              allocate: isDebt ? false : allocate,
              evidenceUrl: evidence.trim() || undefined,
            }
          : undefined,
        isDebt
          ? {
              estMaterial: estMatNum,
              estLabour: estLabNum,
              spentMaterial: parseNum(spentMat),
              spentLabour: parseNum(spentLab),
              remainingFund: parseNum(remainingFund),
              expectedSettlementAt: settleDate ? fromDateInput(settleDate) : undefined,
            }
          : undefined,
        { category: projCategory, scheme, handover: handoverDate ? fromDateInput(handoverDate) : undefined },
      );
      return close();
    }

    if (activeModal === "NEW_PAYMENT") {
      if (!payProject) return void uiAlert("Pilih proyek terlebih dahulu.");
      if (!payNum) return void uiAlert("Nominal pembayaran tidak valid.");
      if (!evidenceOk()) return;
      receivePayment({
        projectId: payProject.id,
        amount: payNum,
        date: ts,
        incomeType: payType,
        allocate,
        description: notes || undefined,
        returnSupportIds: payType === "PELUNASAN" ? returnIds : undefined,
        dpUsed: dpUsedPay && payType !== "PELUNASAN" && payType !== "LAINNYA",
        evidenceUrl: evidence.trim() || undefined,
      });
      return close();
    }

    if (activeModal === "NEW_FEE_DESIGN") {
      const amt = parseNum(value);
      if (!name.trim()) return void uiAlert("Isi nama klien Fee Design.");
      if (!amt) return void uiAlert("Nominal Fee Design tidak valid.");
      if (!evidenceOk()) return;
      addFeeDesign({
        clientName: name.trim(),
        amount: amt,
        date: ts,
        account: feeAccount,
        description: notes.trim() || undefined,
        evidenceUrl: evidence.trim() || undefined,
      });
      return close();
    }

    const num = parseNum(value);
    if (!num) return void uiAlert("Nilai nominal tidak valid.");

    if (activeModal === "NEW_EXPENSE") {
      if (!evidenceOk()) return;
      const finalCategory = category === CUSTOM_OPTION ? customCategoryValue(customCategory) : category;
      const takesProfit = isOwnerCategory(finalCategory);
      let extra: { lossCause?: LossCause; overCap?: boolean } | undefined;
      if (isContingencyCategory(finalCategory)) {
        const proj = activeProjects.find((p) => p.id === selectedProjectId);
        if (!proj) return void uiAlert("Biaya kontingensi wajib ditautkan ke proyek agar jatah per proyek bisa dihitung.");
        if (!lossCause) return void uiAlert("Pilih sebab biaya tak terduga ini.");
        const after = contingencyAfter(proj, transactions, settings, num);
        if (after.level === "LEWAT_PLAFON") {
          const ok = await uiConfirm(
            `Dengan biaya ini, kontingensi ${proj.name} menjadi ${formatRupiah(after.used)}, melewati plafon ${formatRupiah(after.now.cap)} (${settings.contingencyCapPct}% nilai kontrak).\n\nDi atas plafon perlu persetujuan owner dan dihitung sebagai kerugian proyek, bukan beban dana bersama. Disarankan diambil dari Rekening Profit.\n\nOwner sudah menyetujui?`,
          );
          if (!ok) return;
          extra = { lossCause, overCap: true };
        } else {
          if (
            after.level === "HABIS" &&
            !await uiConfirm(
              `Jatah kontingensi ${proj.name} (${formatRupiah(after.now.allowance)}) akan habis terpakai (${formatRupiah(after.used)}). Selisihnya memakai dana kontingensi bersama.\n\nTetap catat?`,
            )
          )
            return;
          extra = { lossCause };
        }
      }
      if (
        takesProfit &&
        debt.totalHole > 0 &&
        !await uiConfirm(
          `Masih ada lubang utang project ${formatRupiah(debt.totalHole)}.\nStrategi pemulihan menyarankan menahan prive/pengambilan profit sampai lubang tertutup.\n\nTetap catat pengeluaran ini?`,
        )
      )
        return;
      // Kontrol dana pos: belanja tidak boleh melebihi dana yang sudah dibagikan dari uang klien.
      const posRow = posLeftFor(computePosBalances(activeProjects, transactions, settings), finalCategory, selectedProjectId || undefined);
      if (posRow && num > posRow.left) {
        const msg = `${posRow.label}${posRow.projectName ? ` · ${posRow.projectName}` : ""}: dana yang sudah dibagikan ${formatRupiah(posRow.allocated)}, terpakai ${formatRupiah(posRow.spent)}, sisa ${formatRupiah(Math.max(0, posRow.left))}.\n\nPengeluaran ${formatRupiah(num)} melebihi sisa dana pos ini sebesar ${formatRupiah(num - Math.max(0, posRow.left))}. Selisih akan memakai dana pos lain atau dana HPP proyek.\n\nTetap catat? (disarankan konfirmasi Owner)`;
        if (!await uiConfirm(msg)) return;
      }
      const needsOwner =
        (num > settings.approvalLimit || takesProfit) && actor.role !== "OWNER";
      if (
        needsOwner &&
        !await uiConfirm(
          `Pengeluaran ini perlu persetujuan owner (${takesProfit ? "prive/dividen" : settings.approvalLimit > 0 ? `di atas ${formatRupiah(settings.approvalLimit)}` : "semua pengeluaran"}).\nTetap dicatat dengan status "Menunggu owner"?`,
        )
      )
        return;
      addExpense(account, num, name, finalCategory, selectedProjectId || undefined, ts, evidence.trim() || undefined, extra);
    } else if (activeModal === "NEW_TRANSFER") {
      if (account === toAccount) return void uiAlert("Rekening asal dan tujuan tidak boleh sama.");
      addTransfer(account, toAccount, num, name, ts);
    } else if (activeModal === "NEW_SUPPORT") {
      if (supportSource === toProjectId) return void uiAlert("Sumber dan penerima talangan tidak boleh sama.");
      if (
        supportLender &&
        targetAnalysis &&
        num > targetAnalysis.safeTalangan &&
        !await uiConfirm(
          `Talangan ${formatRupiah(num)} melebihi batas aman ${formatRupiah(targetAnalysis.safeTalangan)}.\nBagian di atas batas ini tidak akan bisa dikembalikan dari pelunasan ${targetAnalysis.project.name}, sehingga proyek ${supportLender.name} ikut kekurangan dana (gali lubang tutup lubang).\n\nTetap lanjutkan?`,
        )
      )
        return;
      const fromName = supportLender
        ? supportLender.name
        : supportSource === "REK4"
          ? "Dana Pemulihan (Rekening Profit)"
          : "Kas Operasional (Rekening Operasional)";
      const fromAccount: RekeningType = supportLender ? "REK2" : (supportSource as RekeningType);
      const toName = supportTarget ? supportTarget.name : "Operasional Kantor (Kas Perusahaan)";
      addSupport(
        supportLender ? supportLender.id : undefined,
        fromName,
        supportTarget ? supportTarget.id : undefined,
        toName,
        num,
        name || "Talangan modal kerja proyek",
        fromAccount,
        ts,
        supportTarget ? "REK2" : "REK3",
        dueDate ? fromDateInput(dueDate) : undefined,
      );
    }
    close();
  };

  const title: Record<ModalType, [string, string]> = {
    NEW_PROJECT: ["Input Proyek Baru", "Daftarkan kontrak. DP dicatat sesuai nominal yang benar-benar masuk."],
    NEW_PAYMENT: ["Terima Pembayaran Klien", "Catat DP / termin / pelunasan sesuai uang yang masuk ke rekening."],
    NEW_EXPENSE: ["Catat Pengeluaran", "Uang keluar dari rekening sesuai pos anggaran."],
    NEW_TRANSFER: ["Transfer Antar Rekening", "Pemindahan dana antar rekening (tidak mengubah total kas)."],
    NEW_SUPPORT: ["Catat Talangan / Subsidi Silang", "Pinjaman modal kerja antar proyek yang wajib dikembalikan."],
    NEW_FEE_DESIGN: ["Terima Fee Design", "Pendapatan jasa desain. Diakui saat uangnya diterima, terpisah dari proyek produksi."],
    CHANGE_PASSWORD: ["Ubah Kata Sandi", "Perbarui kata sandi akun yang sedang dipakai."],
  };
  const submitLabel: Record<ModalType, string> = {
    NEW_PROJECT: "Simpan Proyek",
    NEW_PAYMENT: "Catat Pembayaran",
    NEW_EXPENSE: "Catat Pengeluaran",
    NEW_TRANSFER: "Catat Transfer",
    NEW_SUPPORT: "Simpan Talangan",
    NEW_FEE_DESIGN: "Catat Fee Design",
    CHANGE_PASSWORD: "Simpan Sandi Baru",
  };

  const evidenceField = (
    <Field
      label={settings.requireEvidence ? "Link Bukti (wajib)" : "Link Bukti"}
      hint="Foto nota / bukti transfer diunggah ke Google Drive, lalu tempel linknya di sini."
    >
      <input type="url" value={evidence} onChange={(e) => setEvidence(e.target.value)} className={inputCls} placeholder="https://drive.google.com/..." />
    </Field>
  );

  const dateField = (
    <Field label="Tanggal Transaksi" hint="Isi sesuai tanggal di mutasi rekening / nota.">
      <input type="date" required value={date} min={minDate} max={toDateInput()} onChange={(e) => setDate(e.target.value)} className={inputCls} />
    </Field>
  );

  return (
    <div className="fixed inset-0 bg-slate-900/50 z-50 flex justify-center p-4 backdrop-blur-sm overflow-y-auto overscroll-contain">
      <div className="bg-white rounded-2xl w-full max-w-lg shadow-2xl border border-slate-200 overflow-hidden my-auto">
        <div className="px-6 py-4 border-b border-slate-100 flex justify-between items-center bg-slate-50">
          <div>
            <h4 className="font-bold text-slate-800 text-base">{title[activeModal][0]}</h4>
            <p className="text-xs text-slate-500 font-medium mt-0.5">{title[activeModal][1]}</p>
          </div>
          <button type="button" onClick={close} className="text-slate-400 hover:text-slate-600 font-bold p-1 rounded-lg">
            ✕
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4">
          {activeModal === "CHANGE_PASSWORD" && (
            <>
              <Field label="Sandi Baru">
                <input required type="password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputCls} placeholder="Minimal 8 karakter" />
              </Field>
              <Field label="Konfirmasi Sandi Baru">
                <input required type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className={inputCls} placeholder="Ulangi kata sandi baru" />
              </Field>
            </>
          )}

          {activeModal === "NEW_PROJECT" && (
            <>
              <Field label="Nama Proyek / Klien">
                <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Contoh: Kitchen Set Ibu Ratna - Citraland" />
              </Field>
              <Field label="Total Nilai Kontrak (Rp)">
                <input
                  required
                  type="number"
                  value={value}
                  onChange={(e) => {
                    setValue(e.target.value);
                    const v = parseNum(e.target.value);
                    setPayAmount(v ? String(Math.round((v * dpPct(scheme)) / 100)) : "");
                  }}
                  className={`${inputCls} font-mono`}
                  placeholder="Contoh: 50000000"
                />
              </Field>
              {!isDebt && (
                <div className="grid grid-cols-1 gap-4">
                  <Field label="Kategori Proyek" hint="Menentukan durasi produksi & instalasi.">
                    <select value={projCategory} onChange={(e) => setProjCategory(e.target.value as ProjectCategory)} className={inputCls}>
                      {(Object.keys(CATEGORY_LABEL) as ProjectCategory[]).map((k) => (
                        <option key={k} value={k}>{CATEGORY_LABEL[k]}</option>
                      ))}
                    </select>
                  </Field>
                  <Field label="Skema Pembayaran">
                    <select
                      value={scheme}
                      onChange={(e) => {
                        const sc = e.target.value as PaymentScheme;
                        setScheme(sc);
                        if (contractValue) setPayAmount(String(Math.round((contractValue * dpPct(sc)) / 100)));
                      }}
                      className={inputCls}
                    >
                      {(Object.keys(SCHEME_LABEL) as PaymentScheme[]).map((k) => (
                        <option key={k} value={k}>{SCHEME_LABEL[k]}</option>
                      ))}
                    </select>
                  </Field>
                </div>
              )}
              <Field label="Catatan Proyek (Opsional)">
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Contoh: Finishing duco putih" />
              </Field>

              <label className="flex items-start gap-2 p-3 bg-rose-50 rounded-xl border border-rose-200 text-xs text-rose-900 cursor-pointer">
                <input type="checkbox" className="mt-0.5" checked={isDebt} onChange={(e) => setIsDebt(e.target.checked)} />
                <span>
                  <b>Utang Project</b> — DP sudah diterima tapi sudah terpakai untuk keperluan lain, sehingga bahan &
                  labour proyek ini masih harus didanai.
                </span>
              </label>

              {isDebt && (
                <>
                  <Field label="DP yang Dulu Diterima (Rp)">
                    <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono`} />
                  </Field>
                  {dateField}
                  <div className="grid grid-cols-2 gap-3">
                    <Field label="Bahan Sudah Dibeli (Rp)">
                      <input type="number" value={spentMat} onChange={(e) => setSpentMat(e.target.value)} className={`${inputCls} font-mono`} placeholder="0" />
                    </Field>
                    <Field label="Labour Sudah Dibayar (Rp)">
                      <input type="number" value={spentLab} onChange={(e) => setSpentLab(e.target.value)} className={`${inputCls} font-mono`} placeholder="0" />
                    </Field>
                    <Field label={`Estimasi Total Bahan (${shares.bahan}%)`}>
                      <input type="number" value={estMat} onChange={(e) => setEstMat(e.target.value)} className={`${inputCls} font-mono`} placeholder={String(defMat)} />
                    </Field>
                    <Field label={`Estimasi Total Labour (${shares.labour}%)`}>
                      <input type="number" value={estLab} onChange={(e) => setEstLab(e.target.value)} className={`${inputCls} font-mono`} placeholder={String(defLab)} />
                    </Field>
                    <Field label="Dana Proyek Masih Ada (Rp)" hint="Biasanya 0 karena DP sudah terpakai.">
                      <input type="number" value={remainingFund} onChange={(e) => setRemainingFund(e.target.value)} className={`${inputCls} font-mono`} placeholder="0" />
                    </Field>
                    <Field label="Perkiraan Pelunasan">
                      <input type="date" value={settleDate} onChange={(e) => setSettleDate(e.target.value)} className={inputCls} />
                    </Field>
                  </div>
                  {debtPreview && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                      <div className="flex justify-between"><span className="text-slate-500">Sisa tagihan (pelunasan nanti)</span><span className="font-mono font-bold text-blue-600">{formatRupiah(debtPreview.outstanding)}</span></div>
                      <div className="flex justify-between"><span className="text-slate-500">Kebutuhan bahan + labour tersisa</span><span className="font-mono font-bold text-rose-600">{formatRupiah(debtPreview.need)}</span></div>
                      <div className={`flex justify-between pt-1 border-t border-slate-200 font-bold ${debtPreview.hole > 0 ? "text-rose-700" : "text-emerald-700"}`}>
                        <span>{debtPreview.hole > 0 ? "Lubang (tidak tertutup pelunasan)" : "Pelunasan cukup menutup kebutuhan"}</span>
                        <span className="font-mono">{formatRupiah(debtPreview.hole > 0 ? debtPreview.hole : debtPreview.cover)}</span>
                      </div>
                    </div>
                  )}
                </>
              )}

              {!isDebt && (
              <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                <input type="checkbox" checked={withDp} onChange={(e) => setWithDp(e.target.checked)} />
                DP sudah diterima
              </label>
              )}

              {!isDebt && withDp && (
                <>
                  <Field label="Nominal DP yang Masuk (Rp)" hint={`Otomatis ${dpPct(scheme)}% dari kontrak, ubah jika klien membayar berbeda.`}>
                    <input type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono`} />
                  </Field>
                  {dateField}
{evidenceField}
                  {planPreview && (
                    <div className="p-3 bg-indigo-50 rounded-xl border border-indigo-200 text-xs text-indigo-950 space-y-1">
                      <p className="font-bold uppercase tracking-wider text-[10px] text-indigo-700">Rencana otomatis dari tanggal DP</p>
                      <div className="flex justify-between"><span>Produksi</span><span className="font-semibold">{fmtDay(new Date(planPreview.productionStart))} – {fmtDay(new Date(planPreview.productionEnd))}</span></div>
                      <div className="flex justify-between"><span>Instalasi selesai</span><span className="font-semibold">{fmtDay(new Date(planPreview.installEnd))}</span></div>
                      <div className="flex justify-between"><span>Serah terima (BAST)</span><span className="font-semibold">{fmtDay(new Date(planPreview.handover))}</span></div>
                      <div className="flex justify-between"><span>Laba diakui di periode</span><span className="font-bold">{periodOfTs(planPreview.handover).label}</span></div>
                      <div className="pt-1 border-t border-indigo-200 space-y-0.5">
                        {planPreview.payments.map((x) => (
                          <div key={x.label} className="flex justify-between">
                            <span>{x.label} {x.pct}% · {fmtDay(new Date(x.due))}</span>
                            <span className="font-mono">{formatRupiah(x.amount)}</span>
                          </div>
                        ))}
                      </div>
                      <label className="block pt-1">
                        <span className="text-[10px] text-indigo-700">Serah terima disepakati lain? (opsional)</span>
                        <input type="date" value={handoverDate} min={date} onChange={(e) => setHandoverDate(e.target.value)} className={`${inputCls} mt-1 bg-white`} />
                      </label>
                    </div>
                  )}
                  <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                    <input type="checkbox" checked={allocate} onChange={(e) => setAllocate(e.target.checked)} />
                    Buat arahan alokasi ke Rekening HPP Proyek, Operasional, dan Profit (bahan diamankan dulu)
                  </label>
                  {allocate && contractValue > 0 && payNum > 0 && (
                    <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                      <div className="flex justify-between font-bold text-slate-800">
                        <span>Alokasi DP ({((payNum / contractValue) * 100).toFixed(0)}% kontrak):</span>
                        <span className="font-mono">{formatRupiah(payNum)}</span>
                      </div>
                      <AllocationPreview
                        amount={payNum}
                        split={computeAllocation(payNum, shares, {
                          contract: contractValue,
                          policy:
                            !isDebt && (scheme === "60_40" || scheme === "30_30_40")
                              ? policyFor({ allocPolicy: "DP_HPP", paymentScheme: scheme, status: "ONGOING", ...(settings.policyV3From ? { policyRev: "V3" as const } : {}) }, settings, scheme, true)
                              : undefined,
                        })}
                      />
                    </div>
                  )}
                </>
              )}
            </>
          )}

          {activeModal === "NEW_PAYMENT" && (
            <>
              <Field label="Proyek">
                <select required value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)} className={inputCls}>
                  <option value="">-- Pilih proyek --</option>
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              {payProject && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between"><span className="text-slate-500">Nilai kontrak</span><span className="font-mono font-bold">{formatRupiah(payProject.totalValue)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Sudah diterima</span><span className="font-mono font-bold text-emerald-600">{formatRupiah(alreadyReceived)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Sisa tagihan</span><span className="font-mono font-bold text-blue-600">{formatRupiah(Math.max(0, payProject.totalValue - alreadyReceived))}</span></div>
                  {payPlan?.next && (
                    <div className="flex justify-between pt-1 border-t border-slate-200">
                      <span className="text-indigo-700 font-semibold">Tagihan sesuai rencana: {payPlan.next.label}</span>
                      <span className="font-mono font-bold text-indigo-700">
                        {formatRupiah(payPlan.next.remaining)} · {fmtDay(new Date(payPlan.next.due))}
                      </span>
                    </div>
                  )}
                </div>
              )}
              <Field label="Jenis Pembayaran">
                <select
                  value={payType}
                  onChange={(e) => {
                    const t = e.target.value as IncomeType;
                    setPayType(t);
                    if (t === "PELUNASAN" && payProject) {
                      setPayAmount(String(Math.max(0, payProject.totalValue - alreadyReceived)));
                    }
                  }}
                  className={inputCls}
                >
                  <option value="DP">DP</option>
                  <option value="TERMIN">Termin</option>
                  <option value="PELUNASAN">Pelunasan</option>
                  <option value="LAINNYA">Lainnya (pekerjaan tambah, dll.)</option>
                </select>
              </Field>
              <Field label="Nominal yang Masuk (Rp)">
                <input required type="number" value={payAmount} onChange={(e) => setPayAmount(e.target.value)} className={`${inputCls} font-mono`} placeholder="Sesuai mutasi rekening" />
              </Field>
              {dateField}
{evidenceField}
              <Field label="Keterangan (Opsional)">
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Contoh: Termin 2 setelah pemasangan kabinet atas" />
              </Field>
              {payType !== "PELUNASAN" && payType !== "LAINNYA" && (
                <label className="flex items-start gap-2 p-3 bg-rose-50 rounded-xl border border-rose-200 text-xs text-rose-900 cursor-pointer">
                  <input type="checkbox" className="mt-0.5" checked={dpUsedPay} onChange={(e) => setDpUsedPay(e.target.checked)} />
                  <span>
                    <b>DP / termin ini sudah terpakai.</b> Dicatat sebagai pembayaran klien (sisa tagihan benar), tetapi tidak menambah
                    saldo rekening dan tidak dialokasikan. Hanya pelunasan yang dibagi ke rekening.
                  </span>
                </label>
              )}
              {!(dpUsedPay && payType !== "PELUNASAN" && payType !== "LAINNYA") && (
                <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={allocate} onChange={(e) => setAllocate(e.target.checked)} />
                  Buat arahan alokasi ke Rekening HPP Proyek, Operasional, dan Profit (bahan diamankan dulu)
                </label>
              )}
              {allocate && !(dpUsedPay && payType !== "PELUNASAN" && payType !== "LAINNYA") && payProject && payNum > 0 && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1.5">
                  {payAnalysis && (
                    <p className="text-[11px] text-rose-800 leading-relaxed">
                      <b>Utang project — hanya pelunasan ini yang dialokasikan (DP sudah terpakai):</b> Rekening HPP Proyek diisi dulu{" "}
                      {formatRupiah(payAnalysis.need)} (labour {formatRupiah(payAnalysis.remLabour)}, sisa bahan
                      {returnSum > 0 ? `, kembalikan talangan terpilih ${formatRupiah(returnSum)}` : ", tanpa pengembalian talangan"}),
                      baru sisanya ke Rekening Operasional & Profit.
                    </p>
                  )}
                  <AllocationPreview
                    amount={payNum}
                    split={computeAllocation(payNum, sharesFor(payProject, shares), {
                      contract: payProject.totalValue,
                      alreadyReceived,
                      debtNeed: payAnalysis?.need,
                      policy: policyFor(payProject, settings),
                    })}
                  />
                </div>
              )}
              {payType === "PELUNASAN" && payProjectSupports.length > 0 && (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-2">
                  <p className="font-bold">Talangan proyek ini: pilih yang dikembalikan dari pelunasan ini</p>
                  <p className="text-[11px] text-amber-800">Tidak ada yang dikembalikan otomatis. Kosongkan bila belum jatuh tempo.</p>
                  {payProjectSupports.map((x) => {
                    const late = x.dueDate && x.dueDate < Date.now();
                    return (
                      <label key={x.id} className="flex items-start gap-2 cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={returnIds.includes(x.id)}
                          onChange={(e) => setReturnIds((prev) => (e.target.checked ? [...prev, x.id] : prev.filter((id) => id !== x.id)))}
                        />
                        <span className="flex-1">
                          Kembalikan ke <b>{x.fromProjectName}</b>:{" "}
                          <span className="font-mono font-bold">{formatRupiah(x.amount)}</span>
                          <span className="block text-[10px] text-amber-700">
                            {x.description} · {x.dueDate ? `jatuh tempo ${toDateInput(x.dueDate)}${late ? " (TERLAMBAT)" : ""}` : "jatuh tempo belum diatur"}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </>
          )}

          {activeModal === "NEW_EXPENSE" && (
            <>
              <Field label="Ambil dari Rekening">
                <select value={account} onChange={(e) => setAccount(e.target.value as RekeningType)} className={inputCls}>
                  {(Object.keys(REKENING_LABEL) as RekeningType[]).map((k) => (
                    <option key={k} value={k}>{REKENING_LABEL[k]}</option>
                  ))}
                </select>
              </Field>
              <Field label="Kategori Pengeluaran">
                <select
                  value={category}
                  onChange={(e) => {
                    setCategory(e.target.value);
                    if (isContingencyCategory(e.target.value)) setAccount("REK3");
                  }}
                  className={inputCls}
                >
                  {categoryGroups().map((g) => (
                    <optgroup key={g.group} label={g.group}>
                      {g.items.map((c) => (
                        <option key={c.value} value={c.value}>{c.label}</option>
                      ))}
                    </optgroup>
                  ))}
                  <optgroup label="Lainnya">
                    <option value={CUSTOM_OPTION}>Lainnya (masuk beban usaha, tulis nama)</option>
                  </optgroup>
                </select>
              </Field>
              {category === CUSTOM_OPTION && (
                <Field label="Nama Kategori Baru">
                  <input required type="text" value={customCategory} onChange={(e) => setCustomCategory(e.target.value)} className={inputCls} placeholder="Contoh: Pemeliharaan Mesin Workshop" />
                </Field>
              )}
              {isContingencyCategory(category) && (
                <Field label="Sebab biaya tak terduga" hint="Dicatat supaya terlihat dari mana kerugian paling sering datang.">
                  <select required value={lossCause} onChange={(e) => setLossCause(e.target.value as LossCause)} className={inputCls}>
                    <option value="">-- Pilih sebab --</option>
                    {(Object.keys(LOSS_CAUSE_LABEL) as LossCause[]).map((k) => (
                      <option key={k} value={k}>{LOSS_CAUSE_LABEL[k]}</option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Tautkan ke Proyek" hint={isContingencyCategory(category) ? "Wajib untuk biaya kontingensi (jatah dihitung per proyek)." : isHppCategory(category) ? "Biaya HPP sebaiknya selalu ditautkan ke proyek agar laba proyek akurat." : undefined}>
                <select value={selectedProjectId} onChange={(e) => setSelectedProjectId(e.target.value)} className={inputCls}>
                  <option value="">-- Pengeluaran Umum (Tanpa Proyek) --</option>
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </Field>
              <Field label="Deskripsi / Keterangan">
                <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Contoh: Beli Multipleks 18mm 15 Lembar" />
              </Field>
              <Field label="Nominal Pengeluaran (Rp)">
                <input required type="number" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} font-mono`} placeholder="Contoh: 3500000" />
              </Field>
              {dateField}
{evidenceField}
            </>
          )}

          {activeModal === "NEW_TRANSFER" && (
            <>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Dari">
                  <select value={account} onChange={(e) => setAccount(e.target.value as RekeningType)} className={inputCls}>
                    {(Object.keys(REKENING_LABEL) as RekeningType[]).map((k) => (
                      <option key={k} value={k}>{k} · {REKENING_LABEL[k]}</option>
                    ))}
                  </select>
                </Field>
                <Field label="Ke">
                  <select value={toAccount} onChange={(e) => setToAccount(e.target.value as RekeningType)} className={inputCls}>
                    {(Object.keys(REKENING_LABEL) as RekeningType[]).map((k) => (
                      <option key={k} value={k}>{k} · {REKENING_LABEL[k]}</option>
                    ))}
                  </select>
                </Field>
              </div>
              <Field label="Nominal (Rp)">
                <input required type="number" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} font-mono`} />
              </Field>
              <Field label="Keterangan (Opsional)">
                <input type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Contoh: Alokasi manual DP proyek X" />
              </Field>
              {dateField}
            </>
          )}

          {activeModal === "NEW_FEE_DESIGN" && (
            <>
              <Field label="Nama Klien">
                <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Contoh: Bu Rani - desain dapur" />
              </Field>
              <Field label="Nominal Fee Design (Rp)">
                <input required type="number" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} font-mono`} placeholder="Sesuai mutasi rekening" />
              </Field>
              <Field label="Uang Masuk ke Rekening" hint="Default Rekening Operasional. Fee Design tidak memakai pembagian HPP proyek.">
                <select value={feeAccount} onChange={(e) => setFeeAccount(e.target.value as RekeningType)} className={inputCls}>
                  {(Object.keys(REKENING_LABEL) as RekeningType[]).map((k) => (
                    <option key={k} value={k}>{REKENING_LABEL[k]}</option>
                  ))}
                </select>
              </Field>
              {dateField}
              {evidenceField}
              <Field label="Keterangan (Opsional)">
                <input type="text" value={notes} onChange={(e) => setNotes(e.target.value)} className={inputCls} placeholder="Contoh: Termin 1 desain 3D" />
              </Field>
              <div className="p-3 bg-sky-50 rounded-xl border border-sky-200 text-xs text-sky-900 leading-relaxed">
                Fee Design masuk sebagai <strong>pendapatan tersendiri</strong> di Laporan Laba Rugi (diakui saat diterima) dan dihitung
                terhadap target omzet bulanan. Bila klien lanjut ke produksi, catat kontrak produksinya sebagai proyek terpisah.
              </div>
            </>
          )}

          {activeModal === "NEW_SUPPORT" && (
            <>
              <Field label="Penerima Talangan">
                <select value={toProjectId} onChange={(e) => setToProjectId(e.target.value)} className={inputCls}>
                  <option value="">-- Operasional Kantor (Kas Umum) --</option>
                  {activeProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.isDebtProject ? "[Utang Project] " : ""}
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>

              {targetAnalysis && (
                <div className="p-3 bg-slate-50 rounded-xl border border-slate-200 text-xs space-y-1">
                  <div className="flex justify-between"><span className="text-slate-500">Bahan belum ada dananya</span><span className="font-mono font-bold">{formatRupiah(targetAnalysis.materialGap)}</span></div>
                  <div className="flex justify-between"><span className="text-slate-500">Sisa tagihan proyek ini</span><span className="font-mono font-bold text-blue-600">{formatRupiah(targetAnalysis.outstanding)}</span></div>
                  <div className="flex justify-between text-emerald-700"><span>Batas talangan aman (kembali dari pelunasan)</span><span className="font-mono font-bold">{formatRupiah(targetAnalysis.safeTalangan)}</span></div>
                  {targetAnalysis.hole > 0 && (
                    <div className="flex justify-between text-rose-700"><span>Lubang — danai dari Rekening Profit, tidak kembali</span><span className="font-mono font-bold">{formatRupiah(targetAnalysis.hole)}</span></div>
                  )}
                </div>
              )}

              <Field label="Sumber Dana">
                <select value={supportSource} onChange={(e) => setSupportSource(e.target.value)} className={inputCls}>
                  <option value="REK4">Dana Pemulihan — Rekening Profit (saldo {formatRupiah(balances.rek4)})</option>
                  <option value="REK3">Kas Operasional — Rekening Operasional (saldo {formatRupiah(balances.rek3)})</option>
                  <optgroup label="Dana HPP proyek lain (Rekening HPP Proyek)">
                    {activeProjects
                      .filter((p) => p.id !== toProjectId)
                      .map((p) => (
                        <option key={p.id} value={p.id}>{p.name}</option>
                      ))}
                  </optgroup>
                </select>
              </Field>

              {lenderAnalysis && (
                <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 space-y-1">
                  <div className="flex justify-between"><span>Dana HPP {lenderAnalysis.project.name}</span><span className="font-mono font-bold">{formatRupiah(lenderAnalysis.fund)}</span></div>
                  <div className="flex justify-between"><span>Kebutuhan bahan + labour proyek itu sendiri</span><span className="font-mono font-bold">{formatRupiah(lenderAnalysis.remMaterial + lenderAnalysis.remLabour)}</span></div>
                  {lenderAnalysis.fund < lenderAnalysis.remMaterial ? (
                    <p className="font-bold text-rose-700 pt-1">
                      Dana HPP proyek ini sendiri belum cukup untuk bahannya. Talangan akan memperbesar kekurangannya —
                      lebih aman dari Rekening Profit.
                    </p>
                  ) : (
                    supportNum > 0 &&
                    lenderAnalysis.fund - supportNum < lenderAnalysis.remMaterial && (
                      <p className="font-bold text-rose-700 pt-1">
                        Setelah talangan, bahan proyek pemberi tidak lagi terdanai penuh. Pastikan pelunasan penerima datang
                        sebelum bahan proyek ini harus dibeli.
                      </p>
                    )
                  )}
                </div>
              )}
              {supportLender && targetAnalysis && supportNum > targetAnalysis.safeTalangan && (
                <p className="text-xs font-bold text-rose-700">
                  Melebihi batas aman {formatRupiah(targetAnalysis.safeTalangan)} — kelebihannya sebaiknya dari Rekening Profit.
                </p>
              )}

              <Field label="Nominal Talangan (Rp)">
                <input required type="number" value={value} onChange={(e) => setValue(e.target.value)} className={`${inputCls} font-mono`} placeholder="Contoh: 15000000" />
              </Field>
              <Field label="Keperluan">
                <input required type="text" value={name} onChange={(e) => setName(e.target.value)} className={inputCls} placeholder="Contoh: Beli HPL untuk utang project" />
              </Field>
              {dateField}
              <Field label="Jatuh Tempo Pengembalian (Opsional)" hint="Kapan talangan ini harus kembali ke sumbernya. Terlambat akan ditandai merah di tab Talangan.">
                <input type="date" value={dueDate} min={date} onChange={(e) => setDueDate(e.target.value)} className={inputCls} />
              </Field>
              <div className="p-3 bg-amber-50 rounded-xl border border-amber-200 text-xs text-amber-900 leading-relaxed">
                Talangan dicatat <strong>OUTSTANDING</strong>. Pengembalian <strong>tidak otomatis</strong>: saat mencatat pelunasan proyek
                penerima, Anda memilih talangan mana yang dikembalikan, atau menekan Kembalikan di tab Talangan.
              </div>
            </>
          )}

          <div className="pt-2">
            <button type="submit" className="w-full bg-navy-600 hover:bg-navy-700 text-white text-xs font-bold uppercase tracking-widest py-3.5 rounded-xl transition-all shadow-sm">
              {submitLabel[activeModal]}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
