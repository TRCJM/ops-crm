"use client";
import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { homeFor, useAuth } from "@/lib/auth";

export default function Home() {
  const { loading, role, user } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (!loading) router.replace(user ? homeFor(role) : "/login");
  }, [loading, role, user, router]);
  return <div className="flex h-dvh items-center justify-center text-sm text-slate-500">Loading…</div>;
}
