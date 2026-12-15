"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Guard } from "@/components/Guard";
import { Toaster } from "@/components/ui";
import { useAuth } from "@/lib/auth";
import { flushPendingPhotos } from "@/lib/uploads";

function OfflineBar() {
  const [online, setOnline] = useState(true);
  const [pending, setPending] = useState(0);
  useEffect(() => {
    const update = async () => {
      setOnline(navigator.onLine);
      setPending(await flushPendingPhotos().catch(() => 0));
    };
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    const t = setInterval(update, 30_000);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
      clearInterval(t);
    };
  }, []);
  if (online && !pending) return null;
  return (
    <div className="bg-amber-100 px-4 py-1.5 text-center text-xs text-amber-900">
      {!online ? "Offline — changes will sync when you're back online." : `${pending} photo(s) waiting to upload…`}
    </div>
  );
}

const TABS = [
  { href: "/crew", label: "Today", icon: "📋" },
  { href: "/crew/log", label: "Vehicle", icon: "🚚" },
  { href: "/crew/availability", label: "Availability", icon: "🗓️" },
];

export default function CrewLayout({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  const { user, signOut } = useAuth();
  return (
    <Guard roles={["Field_Crew"]}>
      <div className="mx-auto flex min-h-dvh max-w-lg flex-col bg-slate-50">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b bg-white px-4 py-3">
          <span className="font-semibold text-brand-700">Ops Crew</span>
          <span className="flex items-center gap-2 text-xs text-slate-500">
            {user?.displayName || user?.email}
            <button className="underline" onClick={signOut}>Sign out</button>
          </span>
        </header>
        <OfflineBar />
        <main className="flex-1 p-4 pb-24">{children}</main>
        <nav className="fixed inset-x-0 bottom-0 z-20 mx-auto flex max-w-lg border-t bg-white pb-[env(safe-area-inset-bottom)]">
          {TABS.map((t) => {
            const active = t.href === "/crew" ? path === "/crew" || path.startsWith("/crew/job") : path.startsWith(t.href);
            return (
              <Link key={t.href} href={t.href} className={`flex flex-1 flex-col items-center py-2 text-xs ${active ? "text-brand-700" : "text-slate-500"}`}>
                <span className="text-lg">{t.icon}</span>
                {t.label}
              </Link>
            );
          })}
        </nav>
        <Toaster />
      </div>
    </Guard>
  );
}
