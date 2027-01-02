import React, { useState } from "react";
import logo from "../assets/logo-mark.png";
import { AccountCards } from "./AccountCards";
import { PosBalances } from "./PosBalances";
import { FinancialSummary } from "./FinancialSummary";
import { BudgetControl } from "./BudgetControl";
import { TargetsAndProgress } from "./TargetsAndProgress";
import { CashFlowChart } from "./CashFlowChart";
import { ProjectList, TransactionHistory } from "./Lists";
import { DailyExpenseReport } from "./DailyExpenseReport";
import { ProjectReport } from "./ProjectReport";
import { ContingencyPanel } from "./ContingencyPanel";
import { ProjectSupportManager } from "./ProjectSupportManager";
import { StrategyPanel } from "./StrategyPanel";
import { ArahanPanel } from "./ArahanPanel";
import { PeriodRecap } from "./PeriodRecap";
import { AuditPanel } from "./AuditPanel";
import { KewajibanAset } from "./KewajibanAset";
import { DaftarKlien } from "./DaftarKlien";
import { useAuth } from "../auth/AuthContext";
import { Modals, ModalType } from "./Modals";
import { CsvExportModal, ReportExportType } from "./CsvExportModal";
import {
  PlusCircle,
  ArrowDownRight,
  CalendarDays,
  Upload,
  LogOut,
  ArrowLeftRight,
  LayoutDashboard,
  FolderKanban,
  FileSpreadsheet,
  AlertTriangle,
  Layers,
  HandCoins,
  Repeat,
  Download,
  ShieldAlert,
  LifeBuoy,
  BookLock,
  ClipboardCheck,
  User,
  Scale,
  Users,
  Palette,
} from "lucide-react";
import { useFinance } from "../store/FinanceContext";
import { FilterPeriod, ROLE_LABEL } from "../types";
import { formatRupiah, cn } from "../utils";
import { uiAlert, uiConfirm } from "../dialog";

export function Dashboard() {
  const [modal, setModal] = useState<ModalType | null>(null);
  const [modalProjectId, setModalProjectId] = useState<string | undefined>();
  const openModal = (m: ModalType, projectId?: string) => {
    setModalProjectId(projectId);
    setModal(m);
  };
  const [activeTab, setActiveTab] = useState<
    "LIST" | "ALL" | "OVERVIEW" | "RECAP" | "STRATEGY" | "PROJECTS" | "SUPPORTS" | "LIABILITIES" | "EXPENSES" | "AUDIT"
  >("LIST");
  // Pindah tab dari tombol peringatan/arahan, lalu gulir ke isi tab agar perubahan terlihat
  const goToTab = (tab: typeof activeTab) => {
    setActiveTab(tab);
    setTimeout(() => document.getElementById("isi-tab")?.scrollIntoView({ behavior: "smooth", block: "start" }), 60);
  };

  const [csvModalOpen, setCsvModalOpen] = useState(false);
  const [csvModalType, setCsvModalType] = useState<ReportExportType>("ALL_COMPREHENSIVE");

  const openCsvExport = (type: ReportExportType = "ALL_COMPREHENSIVE") => {
    setCsvModalType(type);
    setCsvModalOpen(true);
  };

  const {
    filterPeriod,
    setFilterPeriod,
    balances,
    debt,
    needsReconcile,
    dismissReconcile,
    exportData,
    importData,
    actor,
    can,
    syncMode,
    syncError,
    legacyAvailable,
    importLegacyLocal,
    pendingApprovals,
  } = useFinance();
  const { signOut } = useAuth();

  const handleExport = () => {
    const data = exportData();
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    const d = new Date();
    a.href = url;
    a.download = `backup-keuangan-seven-interior-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
    a.click();
    URL.revokeObjectURL(url);
    try {
      localStorage.setItem("seven_interior_last_backup", String(Date.now()));
    } catch {
      /* abaikan */
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!await uiConfirm("Pulihkan data dari file backup? Data yang ada di perangkat ini akan diganti.")) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const res = importData(JSON.parse(String(reader.result)));
        void uiAlert(res.message);
      } catch {
        void uiAlert("File tidak bisa dibaca. Pastikan memilih file backup .json dari aplikasi ini.");
      }
    };
    reader.readAsText(file);
  };

  const lastBackup = Number(localStorage.getItem("seven_interior_last_backup") || 0);
  const backupStale = syncMode === "local" && Date.now() - lastBackup > 7 * 24 * 3600 * 1000;
  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 w-full">
      {/* Header: brand sejajar logo */}
      <header className="bg-white border border-slate-200 rounded-2xl shadow-sm px-4 sm:px-5 py-3.5 mb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-3.5 min-w-0">
          <img
            src={logo}
            alt="Seven Interior"
            className="w-14 h-14 shrink-0 rounded-2xl object-contain bg-white border border-slate-200 p-1.5"
          />
          <div className="min-w-0 border-l border-slate-200 pl-3.5 font-brand leading-none">
            <h1 className="text-[17px] sm:text-lg font-medium text-slate-900 tracking-[0.24em] uppercase truncate">
              Seven Interior
            </h1>
            <p className="text-[10px] sm:text-[11px] font-normal text-slate-500 uppercase tracking-[0.34em] mt-2">
              Finance Division
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2 self-stretch sm:self-auto">
          <span
            className="flex-1 sm:flex-none flex items-center px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-bold text-slate-700 truncate"
            title={`Masuk sebagai ${actor.name}`}
          >
            <User size={14} className="mr-1.5 text-slate-400 shrink-0" /> {actor.name} · {ROLE_LABEL[actor.role]}
          </span>
          <button
            onClick={() => signOut()}
            className="flex items-center px-3.5 py-2 bg-white border border-rose-200 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50 transition-colors uppercase tracking-wider"
          >
            <LogOut size={14} className="mr-1.5" /> Logout
          </button>
        </div>
      </header>

      {/* Menu input: setiap tombol dalam kolom sendiri */}
      <section className="mb-4">
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
          {([
            { key: "NEW_PROJECT", label: "+ Proyek", hint: "Kontrak & DP baru", Icon: PlusCircle, tone: "text-sky-700 bg-sky-50 border-sky-200" },
            { key: "NEW_PAYMENT", label: "Terima Bayar", hint: "Uang masuk klien", Icon: HandCoins, tone: "text-emerald-700 bg-emerald-50 border-emerald-200" },
            { key: "NEW_EXPENSE", label: "Pengeluaran", hint: "Belanja & biaya", Icon: ArrowDownRight, tone: "text-rose-700 bg-rose-50 border-rose-200" },
            { key: "NEW_TRANSFER", label: "Transfer", hint: "Antar rekening", Icon: Repeat, tone: "text-indigo-700 bg-indigo-50 border-indigo-200" },
            { key: "NEW_SUPPORT", label: "Talangan", hint: "Pinjam antar proyek", Icon: ArrowLeftRight, tone: "text-amber-700 bg-amber-50 border-amber-200" },
            { key: "NEW_FEE_DESIGN", label: "Fee Design", hint: "Pendapatan jasa desain", Icon: Palette, tone: "text-violet-700 bg-violet-50 border-violet-200" },
          ] as const).map(({ key, label, hint, Icon, tone }) => (
            <button
              key={key}
              onClick={() => openModal(key)}
              className={cn(key === "NEW_FEE_DESIGN" && "col-span-2 sm:col-span-1", "group flex items-center gap-2.5 sm:gap-3 p-2.5 sm:p-3 bg-white border border-slate-200 rounded-2xl shadow-sm hover:shadow-md hover:-translate-y-0.5 hover:border-slate-300 transition-all text-left")}
            >
              <span className={cn("w-9 h-9 sm:w-10 sm:h-10 shrink-0 rounded-xl border flex items-center justify-center", tone)}>
                <Icon size={19} />
              </span>
              <span className="min-w-0">
                <span className="block text-xs sm:text-[13px] font-extrabold text-slate-800 uppercase tracking-normal sm:tracking-wide leading-tight">{label}</span>
                <span className="block text-[11px] leading-snug text-slate-500 mt-0.5 sm:truncate">{hint}</span>
              </span>
            </button>
          ))}
        </div>

        {/* Baris alat: periode, ekspor, backup */}
        <div className="mt-2.5 flex flex-wrap items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-2xl">
          <div className="relative flex-1 min-w-[190px] sm:flex-none">
            <div className="absolute inset-y-0 left-3 flex items-center pointer-events-none">
              <CalendarDays size={14} className="text-slate-500" />
            </div>
            <select
              value={filterPeriod}
              onChange={(e) => setFilterPeriod(e.target.value as FilterPeriod)}
              className="w-full pl-9 pr-7 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:border-sky-300 focus:outline-none focus:ring-1 focus:ring-sky-500 appearance-none cursor-pointer uppercase tracking-wider"
              title="Periode untuk angka ringkasan dan laporan"
            >
              <option value="THIS_CUTOFF">Periode Ini (26–25)</option>
              <option value="LAST_CUTOFF">Periode Lalu (26–25)</option>
              <option value="7_DAYS">7 Hari Terakhir</option>
              <option value="THIS_MONTH">Bulan Kalender Ini</option>
              <option value="6_MONTHS">6 Bulan Terakhir</option>
              <option value="THIS_YEAR">Tahun Ini</option>
            </select>
          </div>
          <div className="flex flex-wrap gap-2 sm:ml-auto">
            <button
              onClick={() => openCsvExport("ALL_COMPREHENSIVE")}
              className="flex items-center px-3.5 py-2 bg-white border border-emerald-200 rounded-xl text-xs font-bold text-emerald-800 hover:bg-emerald-50 transition-colors uppercase tracking-wider"
              title="Ekspor laporan keuangan ke format CSV (Excel / Google Sheets)"
            >
              <FileSpreadsheet size={14} className="mr-1.5 text-emerald-600" /> Ekspor CSV
            </button>
            <button
              onClick={handleExport}
              className="flex items-center px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors uppercase tracking-wider"
              title="Unduh backup data (.json)"
            >
              <Download size={14} className="mr-1.5" /> Backup
            </button>
            {can("restore") && (
              <label
                className="flex items-center px-3.5 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors uppercase tracking-wider cursor-pointer"
                title="Pulihkan data dari file backup (hanya Owner)"
              >
                <Upload size={14} className="mr-1.5" /> Pulihkan
                <input type="file" accept="application/json,.json" className="hidden" onChange={handleImport} />
              </label>
            )}
          </div>
        </div>
      </section>

      {needsReconcile && (
        <div className="mb-6 p-4 bg-purple-50 border border-purple-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-purple-900">
          <div className="flex items-start gap-3">
            <div className="p-2 bg-purple-600 text-white rounded-xl shrink-0">
              <ShieldAlert size={18} />
            </div>
            <div className="text-xs">
              <p className="font-bold uppercase tracking-wider">Sistem keuangan diperbarui: cocokkan saldo sekali</p>
              <p className="mt-0.5 text-purple-800">
                Versi lama menghitung saldo BCA · Uang Masuk dua kali. Data lama sudah dikonversi (cadangan aslinya tetap disimpan).
                Cek saldo tiap rekening di bawah dengan saldo bank hari ini, lalu klik ikon pensil untuk menyesuaikan yang berbeda.
              </p>
            </div>
          </div>
          <button
            onClick={dismissReconcile}
            className="px-4 py-1.5 bg-purple-600 hover:bg-purple-700 text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-colors shadow-sm self-start sm:self-auto shrink-0"
          >
            Sudah Dicocokkan
          </button>
        </div>
      )}

      {syncError && (
        <div className="mb-6 p-3 bg-rose-50 border border-rose-300 rounded-2xl text-xs text-rose-800 font-semibold">
          Sinkronisasi ke server bermasalah: {syncError}. Perubahan terbaru mungkin belum tersimpan. Periksa koneksi, lalu muat ulang halaman.
        </div>
      )}

      {legacyAvailable && can("restore") && (
        <div className="mb-6 p-3 bg-blue-50 border border-blue-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-blue-900">
          <span>
            Ditemukan data lama di browser ini yang belum ada di server. Unggah sekali agar semua pengguna memakai data yang sama.
          </span>
          <button
            onClick={async () => {
              if (await uiConfirm("Unggah data lama dari browser ini ke server? Lakukan hanya sekali, dari perangkat yang datanya paling lengkap.")) importLegacyLocal();
            }}
            className="px-3 py-1.5 bg-blue-700 text-white font-bold uppercase tracking-wider rounded-xl self-start sm:self-auto shrink-0"
          >
            Unggah Data Lama
          </button>
        </div>
      )}

      {pendingApprovals.length > 0 && (
        <div className="mb-6 p-3 bg-amber-50 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-amber-900">
          <span>
            <b>{pendingApprovals.length}</b> pengeluaran menunggu persetujuan Owner. Tutup buku diblokir sampai selesai.
          </span>
          <button
            onClick={() => goToTab("AUDIT")}
            className="px-3 py-1.5 bg-amber-500 text-white font-bold uppercase tracking-wider rounded-xl self-start sm:self-auto shrink-0"
          >
            Buka Persetujuan
          </button>
        </div>
      )}

      {!needsReconcile && backupStale && (
        <div className="mb-6 p-3 bg-slate-100 border border-slate-200 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-slate-700">
          <span>
            Data hanya tersimpan di browser perangkat ini. Unduh backup minimal seminggu sekali agar tidak hilang.
          </span>
          <button onClick={handleExport} className="px-3 py-1.5 bg-slate-800 text-white font-bold uppercase tracking-wider rounded-xl self-start sm:self-auto shrink-0">
            Backup Sekarang
          </button>
        </div>
      )}

      {/* Outstanding Support Warning Alert */}
      {balances.totalOutstandingSupport > 0 && (
        <div className="mb-6 p-4 bg-amber-500/10 border border-amber-300 rounded-2xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-amber-900">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-amber-500 text-white rounded-xl shrink-0">
              <AlertTriangle size={18} />
            </div>
            <div>
              <p className="text-xs font-bold uppercase tracking-wider">
                Perhatian: Terdapat Kewajiban Talangan Aktif!
              </p>
              <p className="text-xs text-amber-800 mt-0.5">
                Total{" "}
                <span className="font-bold font-mono">
                  {formatRupiah(balances.totalOutstandingSupport)}
                </span>{" "}
                dana talangan/subsidi silang antar proyek belum dikembalikan ke pos asal.
              </p>
            </div>
          </div>
          <button
            onClick={() => goToTab("SUPPORTS")}
            className="px-4 py-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold uppercase tracking-wider rounded-xl transition-colors shadow-sm self-start sm:self-auto shrink-0"
          >
            Lihat & Lunaskan Talangan
          </button>
        </div>
      )}

      <ArahanPanel
        onPayment={(id) => openModal("NEW_PAYMENT", id)}
        onRecap={() => goToTab("RECAP")}
      />

      {/* Menu tab: setiap menu dalam kolom sendiri */}
      <nav id="isi-tab" className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2 mb-6 scroll-mt-4">
        {([
          { id: "LIST", label: "Daftar Klien", Icon: Users, dot: false },
          { id: "ALL", label: "Semua Tampilan", Icon: Layers, dot: false },
          { id: "OVERVIEW", label: "Ringkasan & Firewall Kas", Icon: LayoutDashboard, dot: false },
          { id: "RECAP", label: "Rekap Periode & Tutup Buku", Icon: BookLock, dot: false },
          { id: "STRATEGY", label: "Strategi Utang & Target", Icon: LifeBuoy, dot: debt.totalHole > 0 },
          { id: "PROJECTS", label: "Pipeline & Laba Rugi Proyek", Icon: FolderKanban, dot: false },
          { id: "SUPPORTS", label: "Talangan & Subsidi Silang", Icon: ArrowLeftRight, dot: balances.totalOutstandingSupport > 0 },
          { id: "LIABILITIES", label: "Kewajiban, Aset & Neraca", Icon: Scale, dot: false },
          { id: "EXPENSES", label: "Laporan Pengeluaran & Riwayat", Icon: FileSpreadsheet, dot: false },
          { id: "AUDIT", label: "Audit & Persetujuan", Icon: ClipboardCheck, dot: pendingApprovals.length > 0 },
        ] as const).map(({ id, label, Icon, dot }) => {
          const active = activeTab === id;
          return (
            <button
              key={id}
              onClick={() => setActiveTab(id)}
              className={cn(
                "relative flex items-center gap-2.5 px-3 py-2.5 rounded-xl border text-left text-xs font-bold transition-all",
                active
                  ? "bg-slate-900 border-slate-900 text-white shadow-md"
                  : "bg-white border-slate-200 text-slate-700 shadow-sm hover:border-slate-400 hover:bg-slate-50"
              )}
            >
              <span
                className={cn(
                  "w-8 h-8 shrink-0 rounded-lg flex items-center justify-center",
                  active ? "bg-white/15 text-white" : "bg-slate-100 text-slate-600"
                )}
              >
                <Icon size={16} />
              </span>
              <span className="leading-snug">{label}</span>
              {dot && <span className="absolute top-2 right-2 w-2.5 h-2.5 rounded-full bg-amber-400 ring-2 ring-white animate-pulse" />}
            </button>
          );
        })}
      </nav>

      {/* TAB CONTENT: OVERVIEW */}
      {(activeTab === "ALL" || activeTab === "OVERVIEW") && (
        <>
          <AccountCards />
          <PosBalances />
          <FinancialSummary />
          <BudgetControl />
          {activeTab === "OVERVIEW" && <TargetsAndProgress />}
          <CashFlowChart />
        </>
      )}

      {/* TAB CONTENT: REKAP PERIODE */}
      {(activeTab === "ALL" || activeTab === "RECAP") && <PeriodRecap />}

      {/* TAB CONTENT: STRATEGI UTANG & TARGET */}
      {(activeTab === "ALL" || activeTab === "STRATEGY") && (
        <>
          <StrategyPanel
            onSupport={(id) => openModal("NEW_SUPPORT", id)}
            onPayment={(id) => openModal("NEW_PAYMENT", id)}
          />
          <TargetsAndProgress />
        </>
      )}

      {/* TAB CONTENT: PROJECTS */}
      {(activeTab === "ALL" || activeTab === "PROJECTS") && (
        <div className="space-y-8 mb-8">
          <ProjectList onPayment={(id) => openModal("NEW_PAYMENT", id)} />
          <ProjectReport />
          <ContingencyPanel />
        </div>
      )}

      {/* TAB CONTENT: SUPPORTS (SUBSIDI SILANG) */}
      {(activeTab === "ALL" || activeTab === "SUPPORTS") && (
        <ProjectSupportManager onOpenAddModal={() => openModal("NEW_SUPPORT")} />
      )}

      {/* TAB CONTENT: DAFTAR KLIEN (tab utama, paling depan) */}
      {activeTab === "LIST" && <DaftarKlien onPayment={(id) => openModal("NEW_PAYMENT", id)} />}

      {/* TAB CONTENT: KEWAJIBAN, ASET & NERACA */}
      {(activeTab === "ALL" || activeTab === "LIABILITIES") && <KewajibanAset />}

      {/* TAB CONTENT: EXPENSES & HISTORY */}
      {(activeTab === "ALL" || activeTab === "EXPENSES") && (
        <div className="space-y-8 mb-8">
          <DailyExpenseReport />
          <TransactionHistory />
        </div>
      )}

      {/* TAB CONTENT: AUDIT (tidak ikut "Semua Tampilan" agar tidak terlalu panjang) */}
      {activeTab === "AUDIT" && <AuditPanel />}

      {/* Modals Provider */}
      <Modals activeModal={modal} close={() => setModal(null)} initialProjectId={modalProjectId} />

      {/* CSV Export Reporting Modal */}
      <CsvExportModal
        isOpen={csvModalOpen}
        onClose={() => setCsvModalOpen(false)}
        defaultType={csvModalType}
      />
    </div>
  );
}
