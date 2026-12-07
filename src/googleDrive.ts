import { initializeApp, getApps, getApp } from "firebase/app";
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  User,
} from "firebase/auth";
import firebaseConfig from "../firebase-applet-config.json";

export const SCOPES = [
  "https://www.googleapis.com/auth/drive",
  "https://www.googleapis.com/auth/drive.activity",
  "https://www.googleapis.com/auth/drive.activity.readonly",
  "https://www.googleapis.com/auth/drive.appdata",
  "https://www.googleapis.com/auth/drive.apps.readonly",
  "https://www.googleapis.com/auth/drive.file",
  "https://www.googleapis.com/auth/drive.install",
  "https://www.googleapis.com/auth/drive.meet.readonly",
  "https://www.googleapis.com/auth/drive.metadata",
  "https://www.googleapis.com/auth/drive.metadata.readonly",
  "https://www.googleapis.com/auth/drive.photos.readonly",
  "https://www.googleapis.com/auth/drive.readonly",
  "https://www.googleapis.com/auth/drive.scripts",
] as const;

const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
const auth = getAuth(app);

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
provider.setCustomParameters({ prompt: "consent" });

// Access token disimpan HANYA di memori (tidak di localStorage/sessionStorage).
let isSigningIn = false;
let cachedAccessToken: string | null = null;

export const initDriveAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void,
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      if (cachedAccessToken) {
        onAuthSuccess?.(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthFailure?.();
      }
    } else {
      cachedAccessToken = null;
      onAuthFailure?.();
    }
  });
};

export const googleDriveSignIn = async (): Promise<{
  user: User;
  accessToken: string;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, provider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    if (!credential?.accessToken) {
      throw new Error("Gagal mendapatkan token akses Google Drive.");
    }
    cachedAccessToken = credential.accessToken;
    return { user: result.user, accessToken: cachedAccessToken };
  } finally {
    isSigningIn = false;
  }
};

export const getDriveAccessToken = (): string | null => cachedAccessToken;

export const clearCachedDriveToken = () => {
  cachedAccessToken = null;
};

export const driveSignOut = async () => {
  await auth.signOut();
  cachedAccessToken = null;
};

// ---------------- Google Drive API v3 Helpers ----------------

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  modifiedTime?: string;
  size?: string;
  webViewLink?: string;
  parents?: string[];
}

export class DriveAuthExpiredError extends Error {
  constructor() {
    super("Sesi akses Google Drive telah berakhir. Silakan masuk kembali.");
    this.name = "DriveAuthExpiredError";
  }
}

async function driveFetch(url: string, accessToken: string, init: RequestInit = {}) {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.headers || {}),
      Authorization: `Bearer ${accessToken}`,
    },
  });

  if (res.status === 401) {
    cachedAccessToken = null;
    throw new DriveAuthExpiredError();
  }

  if (!res.ok) {
    let message = `Google Drive API error (${res.status})`;
    try {
      const errJson = await res.json();
      if (errJson?.error?.message) {
        message = errJson.error.message;
      }
    } catch {
      /* abaikan */
    }
    throw new Error(message);
  }

  return res;
}

export const FOLDER_MIME = "application/vnd.google-apps.folder";

export async function listDriveFiles(
  accessToken: string,
  opts: {
    folderId?: string;
    searchText?: string;
    onlyFolders?: boolean;
    onlyFinanceFiles?: boolean;
    pageSize?: number;
  } = {},
): Promise<DriveFile[]> {
  const clauses: string[] = ["trashed = false"];

  if (opts.folderId) {
    clauses.push(`'${opts.folderId.replace(/'/g, "\\'")}' in parents`);
  } else if (!opts.searchText && !opts.onlyFinanceFiles) {
    clauses.push("'root' in parents");
  }

  if (opts.onlyFolders) {
    clauses.push(`mimeType = '${FOLDER_MIME}'`);
  } else if (opts.onlyFinanceFiles) {
    clauses.push(
      "(mimeType = 'application/json' or mimeType = 'text/csv' or mimeType = 'application/vnd.google-apps.spreadsheet' or name contains 'seven-interior' or name contains 'backup')",
    );
  }

  if (opts.searchText?.trim()) {
    const escaped = opts.searchText.trim().replace(/'/g, "\\'");
    clauses.push(`name contains '${escaped}'`);
  }

  const params = new URLSearchParams({
    q: clauses.join(" and "),
    fields: "files(id,name,mimeType,modifiedTime,size,webViewLink,parents)",
    orderBy: "folder,modifiedTime desc",
    pageSize: String(opts.pageSize || 50),
  });

  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken,
  );
  const data = await res.json();
  return Array.isArray(data.files) ? data.files : [];
}

export async function findDriveFolderByName(
  accessToken: string,
  name: string,
  parentId = "root",
): Promise<DriveFile | null> {
  const escapedName = name.replace(/'/g, "\\'");
  const escapedParent = parentId.replace(/'/g, "\\'");
  const params = new URLSearchParams({
    q: `trashed = false and mimeType = '${FOLDER_MIME}' and name = '${escapedName}' and '${escapedParent}' in parents`,
    fields: "files(id,name,mimeType,modifiedTime,webViewLink)",
    pageSize: "1",
  });
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files?${params.toString()}`,
    accessToken,
  );
  const data = await res.json();
  return data.files?.[0] || null;
}

export async function createDriveFolder(
  accessToken: string,
  name: string,
  parentId?: string,
): Promise<DriveFile> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: FOLDER_MIME,
  };
  if (parentId) {
    metadata.parents = [parentId];
  }

  const res = await driveFetch(
    "https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,modifiedTime,webViewLink",
    accessToken,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(metadata),
    },
  );
  return res.json();
}

export async function uploadDriveFile(
  accessToken: string,
  params: {
    name: string;
    mimeType: string;
    content: string;
    folderId?: string;
    overwriteFileId?: string;
  },
): Promise<DriveFile> {
  const boundary = `seven_interior_boundary_${Date.now()}`;
  const metadata: Record<string, unknown> = {
    name: params.name,
    mimeType: params.mimeType,
  };
  if (!params.overwriteFileId && params.folderId) {
    metadata.parents = [params.folderId];
  }

  const body =
    `--${boundary}\r\n` +
    "Content-Type: application/json; charset=UTF-8\r\n\r\n" +
    JSON.stringify(metadata) +
    `\r\n--${boundary}\r\n` +
    `Content-Type: ${params.mimeType}; charset=UTF-8\r\n\r\n` +
    params.content +
    `\r\n--${boundary}--`;

  const endpoint = params.overwriteFileId
    ? `https://www.googleapis.com/upload/drive/v3/files/${params.overwriteFileId}?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink`
    : "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&fields=id,name,mimeType,modifiedTime,size,webViewLink";

  const res = await driveFetch(endpoint, accessToken, {
    method: params.overwriteFileId ? "PATCH" : "POST",
    headers: {
      "Content-Type": `multipart/related; boundary=${boundary}`,
    },
    body,
  });
  return res.json();
}

export async function downloadDriveFileText(
  accessToken: string,
  fileId: string,
): Promise<string> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media`,
    accessToken,
  );
  return res.text();
}

export async function renameDriveFile(
  accessToken: string,
  fileId: string,
  newName: string,
): Promise<DriveFile> {
  const res = await driveFetch(
    `https://www.googleapis.com/drive/v3/files/${fileId}?fields=id,name,mimeType,modifiedTime,size,webViewLink`,
    accessToken,
    {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: newName }),
    },
  );
  return res.json();
}

export async function deleteDriveFile(
  accessToken: string,
  fileId: string,
): Promise<void> {
  await driveFetch(`https://www.googleapis.com/drive/v3/files/${fileId}`, accessToken, {
    method: "DELETE",
  });
}
