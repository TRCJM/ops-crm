"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { limit, orderBy, query, where } from "firebase/firestore";
import { useAuth } from "@/lib/auth";
import { colRef } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import { Guard } from "./Guard";
import { Toaster } from "./ui";

const LINKS = [
  { href: "/board", label: "Board", roles: ["Admin", "Dispatcher"] },
  { href: "/board/inbox", label: "SMS Inbox", roles: ["Admin", "Dispatcher"] },
  { href: "/board/clients", label: "Clients", roles: ["Admin", "Dispatcher"] },
  { href: "/board/alerts", label: "Alerts", roles: ["Admin", "Dispatcher"] },
  { href: "/admin/users", label: "Team", roles: ["Admin"] },
  { href: "/admin/templates", label: "Checklists", roles: ["Admin", "Dispatcher"] },
  { href: "/admin/settings", label: "Settings", roles: ["Admin"] },
];

function useCounts() {
  const unread = useCollection(query(colRef("smsThreads"), where("Unread_By_Dispatch", "==", true), limit(50)), "unread-threads");
  const alerts = useCollection(query(colRef("alerts"), where("Read", "==", false), orderBy("Created_At", "desc"), limit(50)), "unread-alerts");
  return { unread: unread.data.length, alerts: alerts.data.length };
}

function Nav() {
  const { role, user, signOut } = useAuth();
  const path = usePathname();
  const c = useCounts();
  return (
    <header className="sticky top-0 z-30 flex items-center gap-1 border-b border-slate-200 bg-white px-4 py-2">
      <Link href="/board" className="mr-4 font-semibold text-brand-700">Ops CRM</Link>
      <nav className="flex flex-1 flex-wrap gap-1">
        {LINKS.filter((l) => role && l.roles.includes(role)).map((l) => {
          const active = l.href === "/board" ? path === "/board" : path.startsWith(l.href);
          const n = l.href === "/board/inbox" ? c.unread : l.href === "/board/alerts" ? c.alerts : 0;
          return (
            <Link key={l.href} href={l.href} className={`btn-ghost px-2.5 py-1.5 ${active ? "bg-slate-100 text-brand-700" : ""}`}>
              {l.label}
              {n > 0 && <span className="badge bg-red-600 text-white">{n}</span>}
            </Link>
          );
        })}
      </nav>
      <span className="hidden text-xs text-slate-500 sm:inline">{user?.email} · {role}</span>
      <button className="btn-ghost px-2 py-1 text-xs" onClick={signOut}>Sign out</button>
    </header>
  );
}

export function StaffShell({ children, roles = ["Admin", "Dispatcher"] }: { children: ReactNode; roles?: ("Admin" | "Dispatcher")[] }) {
  return (
    <Guard roles={roles}>
      <Nav />
      {children}
      <Toaster />
    </Guard>
  );
}
