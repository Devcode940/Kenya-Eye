import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { signInWithGoogle, signOut as supabaseSignOut, subscribeAuth, supabaseEnabled } from "./supabase";
import type { User as SupabaseUser } from "@supabase/supabase-js";

/** App-facing identity shape (kept small so UI code stays framework-agnostic). */
export interface AppUser {
  id: string;
  email: string;
  displayName: string;
  photoURL: string | null;
}

function mapUser(u: SupabaseUser): AppUser {
  const meta = (u.user_metadata ?? {}) as Record<string, unknown>;
  const name = typeof meta.full_name === "string" && meta.full_name.trim()
    ? meta.full_name
    : typeof meta.name === "string" && meta.name.trim()
      ? meta.name
      : u.email ?? "Signed in";
  const photo = typeof meta.avatar_url === "string" ? meta.avatar_url : typeof meta.picture === "string" ? meta.picture : null;
  return { id: u.id, email: u.email ?? "", displayName: name, photoURL: photo };
}

interface AuthCtx {
  user: AppUser | null;
  loading: boolean;
  demoMode: boolean;
  signIn: () => Promise<void>;
  signOut: () => Promise<void>;
  error: string;
}

const Ctx = createContext<AuthCtx | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(
    () =>
      subscribeAuth((u) => {
        setUser(u ? mapUser(u) : null);
        setLoading(false);
      }),
    [],
  );

  const signIn = async () => {
    setError("");
    try {
      await signInWithGoogle();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  const signOut = async () => {
    await supabaseSignOut();
  };

  return (
    <Ctx.Provider value={{ user, loading, demoMode: !supabaseEnabled, signIn, signOut, error }}>
      {children}
    </Ctx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useAuth must be used within AuthProvider");
  return ctx;
}
