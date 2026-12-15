"use client";
import { useEffect, useState, type ReactNode } from "react";
import type { JobStatus } from "@ops/shared";

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title: string; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4 pt-[8vh]" onMouseDown={onClose}>
      <div className={`card w-full ${wide ? "max-w-3xl" : "max-w-lg"} p-5`} onMouseDown={(e) => e.stopPropagation()} role="dialog" aria-label={title}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="btn-ghost px-2 py-1" onClick={onClose} aria-label="Close">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

export function Field({ label, children, className = "" }: { label: string; children: ReactNode; className?: string }) {
  return (
    <label className={`block ${className}`}>
      <span className="label">{label}</span>
      {children}
    </label>
  );
}

const STATUS_STYLES: Record<JobStatus, string> = {
  Unassigned: "bg-amber-100 text-amber-800",
  Scheduled: "bg-sky-100 text-sky-800",
  "En Route": "bg-indigo-100 text-indigo-800",
  "In Progress": "bg-violet-100 text-violet-800",
  Completed: "bg-emerald-100 text-emerald-800",
};

export function StatusBadge({ status }: { status: JobStatus }) {
  return <span className={`badge ${STATUS_STYLES[status] ?? "bg-slate-100"}`}>{status}</span>;
}

export const SERVICE_COLORS: Record<string, string> = {
  Moving: "border-l-orange-500 bg-orange-50",
  "Commercial Cleaning": "border-l-teal-500 bg-teal-50",
};

export function ErrorText({ children }: { children: ReactNode }) {
  if (!children) return null;
  return <p className="rounded-md bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">{children}</p>;
}

/** Minimal toast: call toast("msg") anywhere. */
let push: ((m: string) => void) | null = null;
export function toast(message: string) {
  push?.(message);
}
export function Toaster() {
  const [items, setItems] = useState<{ id: number; m: string }[]>([]);
  useEffect(() => {
    push = (m) => {
      const id = Date.now() + Math.random();
      setItems((x) => [...x, { id, m }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4000);
    };
    return () => {
      push = null;
    };
  }, []);
  return (
    <div className="pointer-events-none fixed bottom-4 left-1/2 z-[60] flex -translate-x-1/2 flex-col gap-2">
      {items.map((i) => (
        <div key={i.id} className="rounded-md bg-slate-900 px-4 py-2 text-sm text-white shadow-lg">{i.m}</div>
      ))}
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="px-3 py-6 text-center text-sm text-slate-500">{children}</p>;
}
