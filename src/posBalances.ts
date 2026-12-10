// Saldo per pos: dana yang sudah dibagikan dari uang masuk klien (menurut kebijakan proyek),
// dikurangi pengeluaran yang tercatat untuk pos itu. Dipakai sebagai acuan kontrol: pos yang
// sisanya minus berarti belanja melebihi dana yang sudah ada, bukan melebihi plafon kontrak.
import { Project, Transaction, FinanceSettings } from "./types";
import { policyFill, sharesFor, isRealExpense, isRealIncome } from "./finance";
import { policyFor } from "./plan";
import { categoryKind, CategoryKind } from "./categories";

export type PosKey = "BAHAN" | "LABOUR" | "PRIVE" | "OPS" | "TETAP" | "KONTINGENSI";

export interface PosRow {
  id: string;
  key: PosKey;
  label: string;
  account: "REK2" | "REK3";
  projectId?: string;
  projectName?: string;
  allocated: number; // dana yang sudah dibagikan dari uang klien yang masuk
  spent: number; // pengeluaran tercatat pada pos ini
  left: number; // allocated - spent (minus = over)
}

export const POS_LABEL: Record<PosKey, string> = {
  BAHAN: "Bahan",
  LABOUR: "Labour / tukang",
  PRIVE: "Prive",
  OPS: "Ops / petty cash",
  TETAP: "Biaya tetap (gaji, iklan, sewa)",
  KONTINGENSI: "Kontingensi (tak terduga, revisi)",
};

/** Pos yang menanggung sebuah jenis kategori. */
export function posOfKind(kind?: CategoryKind): PosKey | undefined {
  switch (kind) {
    case "BAHAN": return "BAHAN";
    case "LABOUR": return "LABOUR";
    case "PRIVE": return "PRIVE";
    case "KANTOR":
    case "TRANSPORT": return "OPS";
    case "TETAP":
    case "MARKETING": return "TETAP";
    case "KONTINGENSI":
    case "LAINNYA": return "KONTINGENSI";
    default: return undefined; // dividen, pajak: bukan dari pos ini
  }
}
export const posOfCategory = (cat?: string) => posOfKind(categoryKind(cat));

const BUCKET_POS: Record<string, PosKey> = {
  BAHAN: "BAHAN",
  DP_LABOUR: "LABOUR",
  LABOUR_SISA: "LABOUR",
  PRIVE_DP: "PRIVE",
  PETTY: "OPS",
  EXPENSE: "TETAP",
  OPEX_SISA: "KONTINGENSI",
  TAK_TERDUGA_DP: "KONTINGENSI",
};

export function computePosBalances(projects: Project[], transactions: Transaction[], settings: FinanceSettings): PosRow[] {
  const live = transactions.filter((t) => !t.voided && !t.pending);
  const spentOf = (pred: (t: Transaction) => boolean) =>
    live.filter((t) => isRealExpense(t) && pred(t)).reduce((a, t) => a + t.amount, 0);
  const rows: PosRow[] = [];
  const pooled: Record<string, number> = { PRIVE: 0, OPS: 0, TETAP: 0, KONTINGENSI: 0 };

  for (const p of projects) {
    if (p.totalValue <= 0) continue;
    const pol = policyFor(p, settings);
    if (!pol) continue;
    const received = live.filter((t) => t.projectId === p.id && isRealIncome(t)).reduce((a, t) => a + t.amount, 0);
    const fill = policyFill(p.totalValue, sharesFor(p, settings.shares), pol, received);
    const alloc: Record<PosKey, number> = { BAHAN: 0, LABOUR: 0, PRIVE: 0, OPS: 0, TETAP: 0, KONTINGENSI: 0 };
    for (const b of fill) {
      const k = BUCKET_POS[b.key];
      if (k && (b.account === "REK2" || b.account === "REK3")) alloc[k] += b.filled;
    }
    for (const k of ["PRIVE", "OPS", "TETAP", "KONTINGENSI"] as const) pooled[k] += alloc[k];
    // HPP dihitung per proyek selama proyek masih berjalan (setelah serah terima sisa bahan dipindah ke kontingensi)
    if (p.status !== "COMPLETED" && !p.archived) {
      for (const k of ["BAHAN", "LABOUR"] as const) {
        const spent = spentOf((t) => t.projectId === p.id && posOfCategory(t.expenseCategory) === k);
        rows.push({
          id: `${p.id}:${k}`, key: k, label: POS_LABEL[k], account: "REK2",
          projectId: p.id, projectName: p.name, allocated: Math.round(alloc[k]), spent, left: Math.round(alloc[k]) - spent,
        });
      }
    }
  }
  for (const k of ["PRIVE", "OPS", "TETAP", "KONTINGENSI"] as const) {
    const spent = spentOf((t) => posOfCategory(t.expenseCategory) === k);
    rows.push({ id: `POOL:${k}`, key: k, label: POS_LABEL[k], account: "REK3", allocated: Math.round(pooled[k]), spent, left: Math.round(pooled[k]) - spent });
  }
  return rows;
}

/** Sisa dana pos untuk satu pengeluaran baru (undefined bila kategori tidak berasal dari pos). */
export function posLeftFor(rows: PosRow[], cat: string | undefined, projectId?: string): PosRow | undefined {
  const k = posOfCategory(cat);
  if (!k) return undefined;
  if (k === "BAHAN" || k === "LABOUR") return rows.find((r) => r.key === k && r.projectId === projectId);
  return rows.find((r) => r.key === k && r.account === "REK3");
}
