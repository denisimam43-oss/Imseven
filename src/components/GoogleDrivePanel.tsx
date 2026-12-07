import React, { useEffect, useState, useCallback } from "react";
import { User } from "firebase/auth";
import {
  HardDrive,
  CloudUpload,
  FileSpreadsheet,
  FolderPlus,
  RefreshCw,
  Search,
  Folder,
  FileJson,
  FileText,
  Download,
  RotateCcw,
  Trash2,
  Edit2,
  ExternalLink,
  LogOut,
  CheckCircle2,
  AlertTriangle,
  ChevronRight,
  Home,
  X,
} from "lucide-react";
import { useFinance } from "../store/FinanceContext";
import {
  initDriveAuth,
  googleDriveSignIn,
  driveSignOut,
  getDriveAccessToken,
  listDriveFiles,
  findDriveFolderByName,
  createDriveFolder,
  uploadDriveFile,
  downloadDriveFileText,
  renameDriveFile,
  deleteDriveFile,
  DriveFile,
  DriveAuthExpiredError,
  FOLDER_MIME,
} from "../googleDrive";
import {
  generateComprehensiveReportCsv,
  generateTransactionsCsv,
  generateProjectsCsv,
  generateBalancesCsv,
  generateSupportsCsv,
  generateDailyExpenseCsv,
} from "../csvExport";
import { cn, formatDate } from "../utils";

type DriveCsvType =
  | "ALL_COMPREHENSIVE"
  | "TRANSACTIONS"
  | "PROJECTS"
  | "BALANCES"
  | "SUPPORTS"
  | "DAILY_EXPENSES";

const CSV_LABELS: Record<DriveCsvType, string> = {
  ALL_COMPREHENSIVE: "Laporan Lengkap Komprehensif",
  TRANSACTIONS: "Buku Kas & Jurnal Transaksi",
  PROJECTS: "Rekapitulasi Kinerja & Laba Proyek",
  BALANCES: "Saldo 4 Rekening & Firewall Kas",
  SUPPORTS: "Laporan Talangan & Subsidi Silang",
  DAILY_EXPENSES: "Laporan Pengeluaran Harian",
};

const PERIOD_NAMES: Record<string, string> = {
  THIS_CUTOFF: "Periode Ini (26–25)",
  LAST_CUTOFF: "Periode Lalu (26–25)",
  "7_DAYS": "7 Hari Terakhir",
  THIS_MONTH: "Bulan Kalender Ini",
  "6_MONTHS": "6 Bulan Terakhir",
  THIS_YEAR: "Tahun Ini",
};

type ConfirmDialogState =
  | null
  | {
      title: string;
      description: string;
      details?: string[];
      confirmLabel: string;
      destructive?: boolean;
      requireInputText?: { label: string; initialValue: string; placeholder?: string };
      onConfirm: (inputValue?: string) => Promise<void>;
    };

function GoogleSignInButton({
  onClick,
  disabled,
  loading,
}: {
  onClick: () => void;
  disabled?: boolean;
  loading?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || loading}
      className="gsi-material-button"
    >
      <div className="gsi-material-button-state" />
      <div className="gsi-material-button-content-wrapper">
        <div className="gsi-material-button-icon">
          <svg
            version="1.1"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 48 48"
            style={{ display: "block" }}
          >
            <path
              fill="#EA4335"
              d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
            />
            <path
              fill="#4285F4"
              d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
            />
            <path
              fill="#FBBC05"
              d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
            />
            <path
              fill="#34A853"
              d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
            />
            <path fill="none" d="M0 0h48v48H0z" />
          </svg>
        </div>
        <span className="gsi-material-button-contents">
          {loading ? "Connecting..." : "Sign in with Google"}
        </span>
        <span style={{ display: "none" }}>Sign in with Google</span>
      </div>
    </button>
  );
}

function formatBytes(size?: string): string {
  if (!size) return "-";
  const num = Number(size);
  if (!Number.isFinite(num) || num <= 0) return "-";
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${(num / 1024).toFixed(1)} KB`;
  return `${(num / (1024 * 1024)).toFixed(2)} MB`;
}

export function GoogleDrivePanel() {
  const {
    projects,
    transactions,
    filteredTransactions,
    supports,
    settings,
    filterPeriod,
    isInPeriod,
    exportData,
    importData,
  } = useFinance();

  const [needsAuth, setNeedsAuth] = useState(true);
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(() => getDriveAccessToken());
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const [files, setFiles] = useState<DriveFile[]>([]);
  const [loadingFiles, setLoadingFiles] = useState(false);
  const [busyAction, setBusyAction] = useState(false);

  const [searchText, setSearchText] = useState("");
  const [filterMode, setFilterMode] = useState<"ALL" | "FINANCE" | "FOLDERS">("ALL");
  const [folderStack, setFolderStack] = useState<{ id: string; name: string }[]>([]);

  const [csvType, setCsvType] = useState<DriveCsvType>("ALL_COMPREHENSIVE");
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const [confirmDialog, setConfirmDialog] = useState<ConfirmDialogState>(null);
  const [dialogInput, setDialogInput] = useState("");

  const currentFolder = folderStack[folderStack.length - 1];

  const handleDriveError = useCallback((err: unknown) => {
    if (err instanceof DriveAuthExpiredError) {
      setToken(null);
      setNeedsAuth(true);
    }
    const msg = err instanceof Error ? err.message : "Terjadi kesalahan saat mengakses Google Drive.";
    setNotice({ type: "error", text: msg });
  }, []);

  const fetchFiles = useCallback(
    async (activeToken?: string | null) => {
      const tok = activeToken ?? token ?? getDriveAccessToken();
      if (!tok) return;
      setLoadingFiles(true);
      try {
        const list = await listDriveFiles(tok, {
          folderId: currentFolder?.id,
          searchText: searchText.trim() || undefined,
          onlyFolders: filterMode === "FOLDERS",
          onlyFinanceFiles: filterMode === "FINANCE",
        });
        setFiles(list);
      } catch (err) {
        handleDriveError(err);
      } finally {
        setLoadingFiles(false);
      }
    },
    [token, currentFolder?.id, searchText, filterMode, handleDriveError],
  );

  useEffect(() => {
    const unsub = initDriveAuth(
      (authedUser, accessToken) => {
        setUser(authedUser);
        setToken(accessToken);
        setNeedsAuth(false);
      },
      () => {
        setToken(null);
        setNeedsAuth(true);
      },
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!needsAuth && token) {
      fetchFiles(token);
    }
  }, [needsAuth, token, fetchFiles]);

  const handleLogin = async () => {
    setIsLoggingIn(true);
    setNotice(null);
    try {
      const result = await googleDriveSignIn();
      setUser(result.user);
      setToken(result.accessToken);
      setNeedsAuth(false);
      setNotice({
        type: "success",
        text: `Terhubung ke Google Drive (${result.user.email || result.user.displayName || "Akun Google"}).`,
      });
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal masuk dengan Google. Pastikan pop-up diizinkan.";
      setNotice({ type: "error", text: msg });
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleLogout = async () => {
    await driveSignOut();
    setUser(null);
    setToken(null);
    setFiles([]);
    setFolderStack([]);
    setNeedsAuth(true);
    setNotice(null);
  };

  const openConfirm = (cfg: ConfirmDialogState) => {
    if (cfg?.requireInputText) {
      setDialogInput(cfg.requireInputText.initialValue);
    } else {
      setDialogInput("");
    }
    setConfirmDialog(cfg);
  };

  const runConfirmed = async () => {
    if (!confirmDialog) return;
    setBusyAction(true);
    try {
      await confirmDialog.onConfirm(dialogInput);
      setConfirmDialog(null);
    } catch (err) {
      handleDriveError(err);
    } finally {
      setBusyAction(false);
    }
  };

  // Resolve target folder on Drive (asks or uses current folder, or creates "Seven Interior Finance" if user confirms)
  const getTargetFolderInfo = () => {
    if (currentFolder) {
      return { id: currentFolder.id, label: `Folder "${currentFolder.name}"` };
    }
    return { id: undefined, label: 'Folder "Seven Interior Finance" (akan dibuat jika belum ada)' };
  };

  const ensureUploadFolderId = async (tok: string): Promise<string> => {
    if (currentFolder) return currentFolder.id;
    const existing = await findDriveFolderByName(tok, "Seven Interior Finance", "root");
    if (existing) return existing.id;
    const created = await createDriveFolder(tok, "Seven Interior Finance", "root");
    return created.id;
  };

  const promptBackupJson = () => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) {
      setNeedsAuth(true);
      return;
    }
    const d = new Date();
    const defaultName = `backup-keuangan-seven-interior-${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}.json`;
    const folderInfo = getTargetFolderInfo();
    const existingMatch = files.find((f) => f.name === defaultName && f.mimeType !== FOLDER_MIME);

    openConfirm({
      title: existingMatch
        ? "Timpa File Backup di Google Drive?"
        : "Simpan Backup Keuangan ke Google Drive?",
      description: existingMatch
        ? `File "${defaultName}" sudah ada di folder ini. Melanjutkan akan memperbarui isi file tersebut di Google Drive.`
        : `File backup JSON berisi ${projects.length} proyek, ${transactions.length} transaksi, dan ${supports.length} catatan talangan akan diunggah ke Google Drive.`,
      details: [
        `Nama file: ${defaultName}`,
        `Lokasi tujuan: ${folderInfo.label}`,
        existingMatch ? "Operasi: Perbarui / Timpa file yang ada" : "Operasi: Buat file baru di Google Drive",
      ],
      confirmLabel: existingMatch ? "Perbarui File di Drive" : "Simpan ke Google Drive",
      onConfirm: async () => {
        const activeTok = getDriveAccessToken() || tok;
        const folderId = existingMatch ? undefined : await ensureUploadFolderId(activeTok);
        const content = JSON.stringify(exportData(), null, 2);
        const uploaded = await uploadDriveFile(activeTok, {
          name: defaultName,
          mimeType: "application/json",
          content,
          folderId,
          overwriteFileId: existingMatch?.id,
        });
        try {
          localStorage.setItem("seven_interior_last_backup", String(Date.now()));
        } catch {
          /* abaikan */
        }
        setNotice({
          type: "success",
          text: `Backup "${uploaded.name}" berhasil disimpan ke Google Drive.`,
        });
        await fetchFiles(activeTok);
      },
    });
  };

  const promptExportCsvToDrive = () => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) {
      setNeedsAuth(true);
      return;
    }
    const d = new Date();
    const dateStr = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    const filename = `seven-interior-${csvType.toLowerCase()}-${dateStr}.csv`;
    const folderInfo = getTargetFolderInfo();
    const existingMatch = files.find((f) => f.name === filename && f.mimeType !== FOLDER_MIME);

    openConfirm({
      title: existingMatch
        ? "Timpa Laporan CSV di Google Drive?"
        : "Unggah Laporan CSV ke Google Drive?",
      description: existingMatch
        ? `Laporan "${filename}" sudah ada di Google Drive. Konfirmasi untuk memperbarui file tersebut.`
        : `Laporan "${CSV_LABELS[csvType]}" akan dibuat dalam format CSV dan diunggah ke Google Drive Anda.`,
      details: [
        `Jenis laporan: ${CSV_LABELS[csvType]}`,
        `Periode aktif: ${PERIOD_NAMES[filterPeriod] || filterPeriod}`,
        `Nama file: ${filename}`,
        `Lokasi tujuan: ${folderInfo.label}`,
      ],
      confirmLabel: existingMatch ? "Perbarui CSV di Drive" : "Unggah CSV ke Drive",
      onConfirm: async () => {
        const activeTok = getDriveAccessToken() || tok;
        const folderId = existingMatch ? undefined : await ensureUploadFolderId(activeTok);
        let csvContent = "";
        switch (csvType) {
          case "TRANSACTIONS":
            csvContent = generateTransactionsCsv(filteredTransactions, projects, { delimiter: "," });
            break;
          case "PROJECTS":
            csvContent = generateProjectsCsv(projects, transactions, supports, { delimiter: "," });
            break;
          case "BALANCES":
            csvContent = generateBalancesCsv(transactions, settings, { delimiter: "," });
            break;
          case "SUPPORTS":
            csvContent = generateSupportsCsv(
              supports.filter((s) => isInPeriod(s.date)),
              { delimiter: "," },
            );
            break;
          case "DAILY_EXPENSES":
            csvContent = generateDailyExpenseCsv(filteredTransactions, { delimiter: "," });
            break;
          case "ALL_COMPREHENSIVE":
          default:
            csvContent = generateComprehensiveReportCsv(
              {
                projects,
                transactions: filteredTransactions,
                supports: supports.filter((s) => isInPeriod(s.date)),
                settings,
                filterPeriodLabel: PERIOD_NAMES[filterPeriod] || filterPeriod,
                isInPeriod,
              },
              { delimiter: "," },
            );
            break;
        }
        const uploaded = await uploadDriveFile(activeTok, {
          name: filename,
          mimeType: "text/csv",
          content: "\uFEFF" + csvContent,
          folderId,
          overwriteFileId: existingMatch?.id,
        });
        setNotice({
          type: "success",
          text: `Laporan "${uploaded.name}" berhasil diunggah ke Google Drive.`,
        });
        await fetchFiles(activeTok);
      },
    });
  };

  const promptCreateFolder = () => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) return;
    openConfirm({
      title: "Buat Folder Baru di Google Drive",
      description: `Folder baru akan dibuat di ${currentFolder ? `dalam folder "${currentFolder.name}"` : "My Drive (Root)"}.`,
      confirmLabel: "Buat Folder",
      requireInputText: {
        label: "Nama Folder",
        initialValue: "Laporan Seven Interior",
        placeholder: "Masukkan nama folder...",
      },
      onConfirm: async (folderName) => {
        const cleanName = folderName?.trim();
        if (!cleanName) throw new Error("Nama folder tidak boleh kosong.");
        const activeTok = getDriveAccessToken() || tok;
        const created = await createDriveFolder(activeTok, cleanName, currentFolder?.id || "root");
        setNotice({ type: "success", text: `Folder "${created.name}" berhasil dibuat.` });
        await fetchFiles(activeTok);
      },
    });
  };

  const promptRestoreBackup = (file: DriveFile) => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) return;
    openConfirm({
      title: `Pulihkan Data dari "${file.name}"?`,
      description:
        "Data proyek, transaksi, talangan, dan pengaturan di perangkat ini akan diganti dengan isi file backup dari Google Drive.",
      details: [
        `File sumber: ${file.name}`,
        file.modifiedTime ? `Terakhir diubah: ${formatDate(new Date(file.modifiedTime).getTime())}` : "",
      ].filter(Boolean),
      confirmLabel: "Ya, Pulihkan Data",
      destructive: true,
      onConfirm: async () => {
        const activeTok = getDriveAccessToken() || tok;
        const text = await downloadDriveFileText(activeTok, file.id);
        const parsed = JSON.parse(text);
        const res = importData(parsed);
        setNotice({ type: res.ok ? "success" : "error", text: res.message });
      },
    });
  };

  const promptRenameFile = (file: DriveFile) => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) return;
    openConfirm({
      title: "Ubah Nama File di Google Drive?",
      description: `Anda akan mengubah nama "${file.name}" di Google Drive.`,
      confirmLabel: "Simpan Nama Baru",
      requireInputText: {
        label: "Nama File Baru",
        initialValue: file.name,
        placeholder: "Masukkan nama baru...",
      },
      onConfirm: async (newName) => {
        const cleanName = newName?.trim();
        if (!cleanName || cleanName === file.name) return;
        const activeTok = getDriveAccessToken() || tok;
        const updated = await renameDriveFile(activeTok, file.id, cleanName);
        setNotice({ type: "success", text: `Nama file diubah menjadi "${updated.name}".` });
        await fetchFiles(activeTok);
      },
    });
  };

  const promptDeleteFile = (file: DriveFile) => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) return;
    const isFolder = file.mimeType === FOLDER_MIME;
    openConfirm({
      title: `Hapus ${isFolder ? "Folder" : "File"} "${file.name}" dari Google Drive?`,
      description: isFolder
        ? `Folder "${file.name}" beserta isinya akan dihapus permanen dari Google Drive Anda. Tindakan ini tidak dapat dibatalkan.`
        : `File "${file.name}" akan dihapus permanen dari Google Drive Anda. Tindakan ini tidak dapat dibatalkan.`,
      confirmLabel: "Hapus Permanen",
      destructive: true,
      onConfirm: async () => {
        const activeTok = getDriveAccessToken() || tok;
        await deleteDriveFile(activeTok, file.id);
        setNotice({ type: "success", text: `"${file.name}" telah dihapus dari Google Drive.` });
        await fetchFiles(activeTok);
      },
    });
  };

  const handleLocalDownload = async (file: DriveFile) => {
    const tok = token ?? getDriveAccessToken();
    if (!tok) return;
    setBusyAction(true);
    try {
      const content = await downloadDriveFileText(tok, file.id);
      const blob = new Blob([content], { type: file.mimeType || "application/octet-stream" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch (err) {
      handleDriveError(err);
    } finally {
      setBusyAction(false);
    }
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden mb-8">
      {/* Header */}
      <div className="p-6 border-b border-slate-100 flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="p-2.5 bg-sky-50 text-sky-600 rounded-xl border border-sky-100">
            <HardDrive size={20} />
          </span>
          <div>
            <h3 className="font-bold text-slate-800 text-lg">Google Drive • Backup & Arsip Laporan</h3>
            <p className="text-xs font-medium text-slate-500 mt-0.5">
              Simpan cadangan database keuangan (.json), ekspor laporan CSV ke Drive, atau pulihkan data dari cloud.
            </p>
          </div>
        </div>

        {!needsAuth && user && (
          <div className="flex items-center gap-3 flex-wrap">
            <div className="flex items-center gap-2 px-3 py-1.5 bg-emerald-50 border border-emerald-200 rounded-xl text-xs">
              <span className="w-2 h-2 rounded-full bg-emerald-500" />
              <span className="font-semibold text-emerald-900">
                {user.email || user.displayName || "Terhubung"}
              </span>
            </div>
            <button
              type="button"
              onClick={handleLogout}
              className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 rounded-xl text-xs font-bold text-slate-600 transition-colors"
            >
              <LogOut size={13} />
              Putuskan Akun
            </button>
          </div>
        )}
      </div>

      {/* Notice Banner */}
      {notice && (
        <div
          className={cn(
            "mx-6 mt-5 p-3.5 rounded-xl border flex items-center justify-between gap-3 text-xs",
            notice.type === "success"
              ? "bg-emerald-50 border-emerald-200 text-emerald-900"
              : "bg-rose-50 border-rose-200 text-rose-900",
          )}
        >
          <div className="flex items-center gap-2.5">
            {notice.type === "success" ? (
              <CheckCircle2 size={16} className="text-emerald-600 shrink-0" />
            ) : (
              <AlertTriangle size={16} className="text-rose-600 shrink-0" />
            )}
            <span className="font-semibold">{notice.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="p-1 rounded-lg hover:bg-black/5"
            aria-label="Tutup pemberitahuan"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Auth Gate or Connected Workspace */}
      {needsAuth || !token ? (
        <div className="p-10 flex flex-col items-center text-center">
          <div className="w-16 h-16 rounded-2xl bg-sky-50 border border-sky-100 flex items-center justify-center mb-4 text-sky-600">
            <HardDrive size={30} />
          </div>
          <h4 className="text-base font-bold text-slate-800">Hubungkan Akun Google Drive</h4>
          <p className="text-xs text-slate-500 max-w-md mt-1.5 mb-6 leading-relaxed">
            Masuk dengan akun Google Anda untuk menyimpan backup keuangan Seven Interior langsung ke Google Drive,
            mengunggah laporan CSV, serta menelusuri atau memulihkan arsip Anda.
          </p>
          <GoogleSignInButton onClick={handleLogin} loading={isLoggingIn} />
        </div>
      ) : (
        <div className="p-6 space-y-6">
          {/* Quick Cloud Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Backup JSON Card */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5">
                  <FileJson size={15} className="text-navy-600" />
                  Backup Database Keuangan (.json)
                </h4>
                <p className="text-[11px] text-slate-500 mt-1">
                  Simpan seluruh proyek ({projects.length}), transaksi ({transactions.length}), & talangan ({supports.length}) ke Google Drive.
                </p>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={promptBackupJson}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-navy-600 hover:bg-navy-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm shrink-0 transition-colors"
              >
                <CloudUpload size={14} />
                Simpan Backup
              </button>
            </div>

            {/* Upload CSV Report Card */}
            <div className="p-4 rounded-2xl border border-slate-200 bg-slate-50/70 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex-1 min-w-0">
                <h4 className="text-xs font-extrabold uppercase tracking-wider text-slate-700 flex items-center gap-1.5 mb-1.5">
                  <FileSpreadsheet size={15} className="text-emerald-600" />
                  Simpan Laporan CSV ke Drive
                </h4>
                <select
                  value={csvType}
                  onChange={(e) => setCsvType(e.target.value as DriveCsvType)}
                  className="w-full px-3 py-1.5 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
                >
                  {(Object.keys(CSV_LABELS) as DriveCsvType[]).map((k) => (
                    <option key={k} value={k}>
                      {CSV_LABELS[k]}
                    </option>
                  ))}
                </select>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={promptExportCsvToDrive}
                className="flex items-center justify-center gap-1.5 px-4 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold uppercase tracking-wider shadow-sm shrink-0 transition-colors self-stretch sm:self-end"
              >
                <CloudUpload size={14} />
                Unggah CSV
              </button>
            </div>
          </div>

          {/* Browser Controls */}
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 pt-2 border-t border-slate-100">
            {/* Breadcrumb & Filter */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-1 text-xs font-semibold text-slate-600 bg-slate-100 px-3 py-1.5 rounded-xl">
                <button
                  type="button"
                  onClick={() => setFolderStack([])}
                  className="flex items-center gap-1 hover:text-navy-700 transition-colors"
                >
                  <Home size={13} />
                  <span>Drive</span>
                </button>
                {folderStack.map((f, idx) => (
                  <React.Fragment key={f.id}>
                    <ChevronRight size={13} className="text-slate-400" />
                    <button
                      type="button"
                      onClick={() => setFolderStack((prev) => prev.slice(0, idx + 1))}
                      className="hover:text-navy-700 font-bold text-slate-800 truncate max-w-[140px]"
                    >
                      {f.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <div className="flex bg-slate-100 p-1 rounded-xl text-[11px] font-semibold text-slate-600">
                {(
                  [
                    ["ALL", "Semua"],
                    ["FINANCE", "Backup & Laporan"],
                    ["FOLDERS", "Folder"],
                  ] as const
                ).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setFilterMode(k)}
                    className={cn(
                      "px-2.5 py-1 rounded-lg transition-all",
                      filterMode === k ? "bg-white text-slate-900 shadow-2xs font-bold" : "hover:text-slate-900",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Search & Folder Actions */}
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                  placeholder="Cari file di Drive..."
                  className="pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-medium text-slate-700 focus:outline-none focus:ring-1 focus:ring-sky-500 w-48"
                />
              </div>
              <button
                type="button"
                onClick={promptCreateFolder}
                disabled={busyAction}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 transition-colors"
              >
                <FolderPlus size={14} className="text-amber-600" />
                Folder Baru
              </button>
              <button
                type="button"
                onClick={() => fetchFiles()}
                disabled={loadingFiles}
                className="flex items-center gap-1.5 px-3 py-1.5 bg-white border border-slate-200 hover:bg-slate-50 rounded-xl text-xs font-bold text-slate-700 transition-colors"
                title="Muat ulang daftar file"
              >
                <RefreshCw size={13} className={cn(loadingFiles && "animate-spin")} />
                Segarkan
              </button>
            </div>
          </div>

          {/* File List Table */}
          <div className="border border-slate-200 rounded-2xl overflow-hidden">
            <div className="overflow-x-auto max-h-[420px] overflow-y-auto">
              <table className="w-full text-left border-collapse">
                <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-500 tracking-wider sticky top-0">
                  <tr className="border-b border-slate-100">
                    <th className="px-5 py-3">Nama File / Folder</th>
                    <th className="px-4 py-3">Diubah</th>
                    <th className="px-4 py-3 text-right">Ukuran</th>
                    <th className="px-5 py-3 text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="text-xs divide-y divide-slate-100">
                  {loadingFiles ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-10 text-center text-slate-400 font-medium">
                        Memuat daftar file Google Drive...
                      </td>
                    </tr>
                  ) : files.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="px-6 py-10 text-center text-slate-400 font-medium">
                        Tidak ada file yang ditemukan di lokasi ini.
                      </td>
                    </tr>
                  ) : (
                    files.map((file) => {
                      const isFolder = file.mimeType === FOLDER_MIME;
                      const isJson =
                        file.mimeType === "application/json" || file.name.toLowerCase().endsWith(".json");
                      const isCsv =
                        file.mimeType === "text/csv" || file.name.toLowerCase().endsWith(".csv");
                      const isGoogleDoc = file.mimeType.startsWith("application/vnd.google-apps.");

                      return (
                        <tr key={file.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="px-5 py-3">
                            <div className="flex items-center gap-2.5">
                              {isFolder ? (
                                <Folder size={16} className="text-amber-500 shrink-0" />
                              ) : isJson ? (
                                <FileJson size={16} className="text-navy-600 shrink-0" />
                              ) : isCsv || file.mimeType.includes("spreadsheet") ? (
                                <FileSpreadsheet size={16} className="text-emerald-600 shrink-0" />
                              ) : (
                                <FileText size={16} className="text-slate-400 shrink-0" />
                              )}

                              {isFolder ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setFolderStack((prev) => [...prev, { id: file.id, name: file.name }])
                                  }
                                  className="font-bold text-slate-800 hover:text-sky-700 text-left truncate max-w-[280px]"
                                >
                                  {file.name}
                                </button>
                              ) : (
                                <span className="font-semibold text-slate-700 truncate max-w-[280px]" title={file.name}>
                                  {file.name}
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                            {file.modifiedTime
                              ? formatDate(new Date(file.modifiedTime).getTime(), "dd/MM/yy HH:mm")
                              : "-"}
                          </td>
                          <td className="px-4 py-3 text-right text-slate-500 font-mono text-[11px] whitespace-nowrap">
                            {isFolder ? "-" : formatBytes(file.size)}
                          </td>
                          <td className="px-5 py-3">
                            <div className="flex items-center justify-end gap-1.5">
                              {isJson && (
                                <button
                                  type="button"
                                  onClick={() => promptRestoreBackup(file)}
                                  disabled={busyAction}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 rounded-lg text-[11px] font-bold transition-colors"
                                  title="Pulihkan backup keuangan ini ke aplikasi"
                                >
                                  <RotateCcw size={12} />
                                  Pulihkan
                                </button>
                              )}
                              {!isFolder && !isGoogleDoc && (
                                <button
                                  type="button"
                                  onClick={() => handleLocalDownload(file)}
                                  disabled={busyAction}
                                  className="p-1.5 text-slate-500 hover:text-navy-700 hover:bg-slate-100 rounded-lg transition-colors"
                                  title="Unduh ke perangkat"
                                >
                                  <Download size={14} />
                                </button>
                              )}
                              {file.webViewLink && (
                                <a
                                  href={file.webViewLink}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="p-1.5 text-slate-500 hover:text-sky-700 hover:bg-sky-50 rounded-lg transition-colors"
                                  title="Buka di Google Drive"
                                >
                                  <ExternalLink size={14} />
                                </a>
                              )}
                              <button
                                type="button"
                                onClick={() => promptRenameFile(file)}
                                disabled={busyAction}
                                className="p-1.5 text-slate-500 hover:text-amber-700 hover:bg-amber-50 rounded-lg transition-colors"
                                title="Ubah nama"
                              >
                                <Edit2 size={14} />
                              </button>
                              <button
                                type="button"
                                onClick={() => promptDeleteFile(file)}
                                disabled={busyAction}
                                className="p-1.5 text-slate-500 hover:text-rose-700 hover:bg-rose-50 rounded-lg transition-colors"
                                title="Hapus dari Google Drive"
                              >
                                <Trash2 size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Modal for Mutating / Destructive Drive Operations */}
      {confirmDialog && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/60 backdrop-blur-sm">
          <div
            className="bg-white rounded-2xl w-full max-w-md shadow-2xl border border-slate-200 overflow-hidden"
            role="dialog"
            aria-modal="true"
          >
            <div
              className={cn(
                "px-6 py-4 border-b flex items-center justify-between",
                confirmDialog.destructive
                  ? "bg-rose-50 border-rose-100 text-rose-900"
                  : "bg-slate-50 border-slate-100 text-slate-800",
              )}
            >
              <div className="flex items-center gap-2.5">
                {confirmDialog.destructive && <AlertTriangle size={18} className="text-rose-600 shrink-0" />}
                <h4 className="font-bold text-sm">{confirmDialog.title}</h4>
              </div>
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmDialog(null)}
                className="text-slate-400 hover:text-slate-600 p-1 rounded-lg"
              >
                <X size={16} />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs">
              <p className="text-slate-600 leading-relaxed">{confirmDialog.description}</p>

              {confirmDialog.details && confirmDialog.details.length > 0 && (
                <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-1 text-[11px] text-slate-700">
                  {confirmDialog.details.map((line, i) => (
                    <div key={i} className="font-medium break-all">
                      • {line}
                    </div>
                  ))}
                </div>
              )}

              {confirmDialog.requireInputText && (
                <div>
                  <label className="block text-[11px] font-bold text-slate-600 uppercase tracking-wider mb-1">
                    {confirmDialog.requireInputText.label}
                  </label>
                  <input
                    type="text"
                    value={dialogInput}
                    onChange={(e) => setDialogInput(e.target.value)}
                    placeholder={confirmDialog.requireInputText.placeholder}
                    className="w-full px-3.5 py-2 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500"
                  />
                </div>
              )}
            </div>

            <div className="px-6 py-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2.5">
              <button
                type="button"
                disabled={busyAction}
                onClick={() => setConfirmDialog(null)}
                className="px-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100 transition-colors"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={
                  busyAction ||
                  Boolean(confirmDialog.requireInputText && !dialogInput.trim())
                }
                onClick={runConfirmed}
                className={cn(
                  "px-4 py-2 rounded-xl text-xs font-bold text-white uppercase tracking-wider transition-colors shadow-sm disabled:opacity-50",
                  confirmDialog.destructive
                    ? "bg-rose-600 hover:bg-rose-700"
                    : "bg-navy-600 hover:bg-navy-700",
                )}
              >
                {busyAction ? "Memproses..." : confirmDialog.confirmLabel}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
