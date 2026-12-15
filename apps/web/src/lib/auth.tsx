"use client";
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from "react";
import { onIdTokenChanged, signOut as fbSignOut, type User as FbUser } from "firebase/auth";
import type { AuthRole } from "@ops/shared";
import { auth } from "./firebase";

interface AuthState {
  user: FbUser | null;
  role: AuthRole | null;
  clientId: string | null;
  loading: boolean;
  refreshClaims: () => Promise<void>;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<FbUser | null>(null);
  const [role, setRole] = useState<AuthRole | null>(null);
  const [clientId, setClientId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const read = useCallback(async (u: FbUser | null, force = false) => {
    if (!u) {
      setRole(null);
      setClientId(null);
      return;
    }
    const t = await u.getIdTokenResult(force);
    setRole((t.claims.role as AuthRole) ?? null);
    setClientId((t.claims.clientId as string) ?? null);
  }, []);

  useEffect(
    () =>
      onIdTokenChanged(auth, async (u) => {
        setUser(u);
        await read(u);
        setLoading(false);
      }),
    [read],
  );

  const value: AuthState = {
    user,
    role,
    clientId,
    loading,
    refreshClaims: async () => {
      if (auth.currentUser) await read(auth.currentUser, true);
    },
    signOut: () => fbSignOut(auth),
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAuth() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useAuth outside AuthProvider");
  return v;
}

export function homeFor(role: AuthRole | null): string {
  switch (role) {
    case "Admin":
    case "Dispatcher":
      return "/board";
    case "Field_Crew":
      return "/crew";
    case "Client":
      return "/portal";
    default:
      return "/login";
  }
}
