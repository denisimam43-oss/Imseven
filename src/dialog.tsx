// Dialog di dalam aplikasi, pengganti window.alert/confirm/prompt.
// Dialog bawaan browser diblokir saat aplikasi berjalan di dalam bingkai (pratinjau
// Google AI Studio dan halaman terbit ai.studio), sehingga tombol yang memakainya tidak bereaksi.
import React, { useEffect, useRef, useState } from "react";

type Req =
  | { kind: "alert"; message: string; resolve: (v: void) => void }
  | { kind: "confirm"; message: string; resolve: (v: boolean) => void }
  | { kind: "prompt"; message: string; initial: string; resolve: (v: string | null) => void };

let push: ((r: Req) => void) | null = null;
const waiting: Req[] = [];

function enqueue(r: Req) {
  if (push) push(r);
  else waiting.push(r);
}

export function uiAlert(message: string): Promise<void> {
  return new Promise((resolve) => enqueue({ kind: "alert", message, resolve }));
}
export function uiConfirm(message: string): Promise<boolean> {
  return new Promise((resolve) => enqueue({ kind: "confirm", message, resolve }));
}
export function uiPrompt(message: string, initial = ""): Promise<string | null> {
  return new Promise((resolve) => enqueue({ kind: "prompt", message, initial, resolve }));
}

export function DialogHost() {
  const [queue, setQueue] = useState<Req[]>([]);
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const okRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    push = (r) => setQueue((q) => [...q, r]);
    if (waiting.length) setQueue((q) => [...q, ...waiting.splice(0)]);
    return () => {
      push = null;
    };
  }, []);

  const cur = queue[0];
  useEffect(() => {
    if (!cur) return;
    setText(cur.kind === "prompt" ? cur.initial : "");
    const t = setTimeout(() => (cur.kind === "prompt" ? inputRef.current?.focus() : okRef.current?.focus()), 0);
    return () => clearTimeout(t);
  }, [cur]);

  if (!cur) return null;

  const close = (ok: boolean) => {
    if (cur.kind === "alert") cur.resolve();
    else if (cur.kind === "confirm") cur.resolve(ok);
    else cur.resolve(ok ? text : null);
    setQueue((q) => q.slice(1));
  };

  return (
    <div
      className="fixed inset-0 z-[1000] bg-slate-900/50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      onKeyDown={(e) => {
        if (e.key === "Escape") close(false);
      }}
    >
      <div className="w-full max-w-md bg-white rounded-2xl shadow-xl border border-slate-200 p-5">
        <p className="text-sm text-slate-800 whitespace-pre-line">{cur.message}</p>
        {cur.kind === "prompt" && (
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") close(true);
            }}
            className="mt-3 w-full px-3 py-2 bg-slate-50 border border-slate-200 rounded-xl text-sm focus:outline-none focus:border-slate-500"
          />
        )}
        <div className="mt-5 flex justify-end gap-2">
          {cur.kind !== "alert" && (
            <button
              type="button"
              onClick={() => close(false)}
              className="px-4 py-2 rounded-xl text-xs font-bold text-slate-600 hover:bg-slate-100"
            >
              Batal
            </button>
          )}
          <button
            ref={okRef}
            type="button"
            onClick={() => close(true)}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-slate-900 text-white"
          >
            {cur.kind === "confirm" ? "Ya, lanjutkan" : "OK"}
          </button>
        </div>
      </div>
    </div>
  );
}
