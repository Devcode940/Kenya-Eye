// Supabase Auth (Google sign-in). Configure via .env (see .env.example):
//   VITE_SUPABASE_URL, VITE_SUPABASE_ANON_KEY
// Both values are client-public (they ship in the browser bundle by design).
// When not configured, the app runs in demo mode (no Google sign-in) and all
// viewing features still work locally — nothing breaks.
//
// Flow: signInWithGoogle() → OAuth redirect to Google → Supabase redirects
// back to the site root with ?code= (PKCE) → supabase-js exchanges it and
// persists the session; onAuthStateChange pushes it to subscribers.
import { createClient, type SupabaseClient, type User as SupabaseUser } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anon = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabaseEnabled = Boolean(url && anon);

export const supabaseClient: SupabaseClient | null = supabaseEnabled
  ? createClient(url as string, anon as string, {
      auth: { persistSession: true, detectSessionInUrl: true, flowType: "pkce" },
    })
  : null;

export async function signInWithGoogle(): Promise<void> {
  if (!supabaseClient) {
    throw new Error("Supabase not configured — set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (see .env.example). Demo mode active.");
  }
  const { error } = await supabaseClient.auth.signInWithOAuth({
    provider: "google",
    // PKCE: the code lands on the site root; supabase-js exchanges it on load.
    options: { redirectTo: `${window.location.origin}/` },
  });
  if (error) throw error;
}

export async function signOut(): Promise<void> {
  await supabaseClient?.auth.signOut();
}

export function subscribeAuth(cb: (user: SupabaseUser | null) => void): () => void {
  if (!supabaseClient) {
    cb(null);
    return () => {};
  }
  void supabaseClient.auth.getSession().then(({ data }) => cb(data.session?.user ?? null));
  const { data: sub } = supabaseClient.auth.onAuthStateChange((_event, session) => cb(session?.user ?? null));
  return () => sub.subscription.unsubscribe();
}

/** Current session access token (null when signed out / not configured). */
export async function citizenToken(): Promise<string | null> {
  if (!supabaseClient) return null;
  const { data } = await supabaseClient.auth.getSession();
  return data.session?.access_token ?? null;
}
