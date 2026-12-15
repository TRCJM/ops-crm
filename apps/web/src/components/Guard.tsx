"use client";
import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import type { AuthRole } from "@ops/shared";
import { homeFor, useAuth } from "@/lib/auth";

/** Client-side route guard. Data access is enforced server-side by Firestore rules. */
export function Guard({ roles, loginPath = "/login", children }: { roles: AuthRole[]; loginPath?: string; children: ReactNode }) {
  const { user, role, loading } = useAuth();
  const router = useRouter();
  const allowed = !!user && !!role && roles.includes(role);

  useEffect(() => {
    if (loading) return;
    if (!user) router.replace(loginPath);
    else if (!allowed) router.replace(role ? homeFor(role) : loginPath);
  }, [loading, user, role, allowed, router, loginPath]);

  if (loading || !allowed)
    return <div className="flex h-dvh items-center justify-center text-sm text-slate-500">Loading…</div>;
  return <>{children}</>;
}
