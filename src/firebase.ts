// Koneksi Firebase (penyimpanan online + login per orang).
// Sumber konfigurasi (urutan prioritas):
//  1. Variabel VITE_FIREBASE_* (file .env / hosting).
//  2. firebase-applet-config.json yang dibuat otomatis oleh Google AI Studio.
// Jika keduanya kosong, aplikasi berjalan dalam MODE LOKAL (data hanya di browser
// perangkat ini) -- lihat FIREBASE-SETUP.md.
import { initializeApp, type FirebaseApp } from "firebase/app";
import { getAuth, type Auth } from "firebase/auth";
import { initializeFirestore, type Firestore } from "firebase/firestore";

const env = import.meta.env;

type AppletConfig = Partial<{
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  storageBucket: string;
  messagingSenderId: string;
  firestoreDatabaseId: string;
}>;

// Dibaca bila ada; build tetap jalan walau file tidak ada.
const appletFiles = import.meta.glob<AppletConfig>("../firebase-applet-config.json", {
  eager: true,
  import: "default",
});
const applet: AppletConfig = Object.values(appletFiles)[0] ?? {};

const pick = (v: unknown, fallback?: string) => {
  const s = typeof v === "string" ? v.trim() : "";
  return s || fallback?.trim() || undefined;
};

const config = {
  apiKey: pick(env.VITE_FIREBASE_API_KEY, applet.apiKey),
  authDomain: pick(env.VITE_FIREBASE_AUTH_DOMAIN, applet.authDomain),
  projectId: pick(env.VITE_FIREBASE_PROJECT_ID, applet.projectId),
  appId: pick(env.VITE_FIREBASE_APP_ID, applet.appId),
  storageBucket: pick(env.VITE_FIREBASE_STORAGE_BUCKET, applet.storageBucket),
  messagingSenderId: pick(env.VITE_FIREBASE_MESSAGING_SENDER_ID, applet.messagingSenderId),
};

export const firebaseEnabled = !!(config.apiKey && config.projectId && config.appId);

let app: FirebaseApp | undefined;
let authInstance: Auth | undefined;
let dbInstance: Firestore | undefined;
/** Nama database Firestore yang dipakai (untuk ditampilkan saat diagnosa). */
export let databaseId = "";

if (firebaseEnabled) {
  app = initializeApp(config);
  authInstance = getAuth(app);
  // Database bernama (mis. "seven-finance") bila bukan database bawaan "(default)".
  // Project Firebase dipakai bersama aplikasi AI Studio lain, jadi Seven Finance memakai
  // database sendiri "seven-finance" agar aturan keamanan & datanya tidak bercampur.
  // Sengaja tidak memakai firestoreDatabaseId dari AI Studio, karena AI Studio bisa
  // mengarahkannya ke database otomatisnya sendiri.
  databaseId = pick(env.VITE_FIREBASE_DATABASE_ID) ?? "seven-finance";
  dbInstance =
    databaseId === "(default)"
      ? initializeFirestore(app, { ignoreUndefinedProperties: true })
      : initializeFirestore(app, { ignoreUndefinedProperties: true }, databaseId);
}

export const auth = authInstance as Auth;
export const db = dbInstance as Firestore;
