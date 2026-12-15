import { createServerClient } from "@supabase/ssr";
import type { Cookie } from "@playwright/test";
import { e2eEnv } from "./env";
import type { E2EUser } from "./users";

type BrowserCookie = Omit<Cookie, "domain" | "path" | "expires"> & { url: string; expires?: number };

const cache = new Map<string, Promise<{ name: string; value: string }[]>>();

/**
 * Signs the user in against Supabase Auth directly (not through the app's sign-in action, which is rate limited
 * per IP) and returns the auth cookies exactly as @supabase/ssr writes them. Each user signs in once per worker;
 * every test context then reuses the same session, like a saved storageState.
 */
async function authCookies(user: E2EUser): Promise<{ name: string; value: string }[]> {
  let pending = cache.get(user.id);
  if (!pending) {
    pending = (async () => {
      const jar = new Map<string, string>();
      const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
      if (!anonKey) throw new Error("NEXT_PUBLIC_SUPABASE_ANON_KEY is not set");
      const supabase = createServerClient(e2eEnv.supabaseUrl, anonKey, {
        cookies: {
          getAll: () => [...jar].map(([name, value]) => ({ name, value })),
          setAll: (cookies) => {
            for (const c of cookies) {
              if (c.value) jar.set(c.name, c.value);
              else jar.delete(c.name);
            }
          },
        },
      });
      const { error } = await supabase.auth.signInWithPassword({ email: user.email, password: user.password });
      if (error) throw new Error(`sign-in for ${user.email} failed: ${error.code ?? error.message}`);
      // The cookie write happens in the auth state listener; give it a tick.
      for (let i = 0; i < 20 && jar.size === 0; i++) await new Promise((r) => setTimeout(r, 25));
      if (jar.size === 0) throw new Error("Supabase did not write a session cookie");
      return [...jar].map(([name, value]) => ({ name, value }));
    })();
    cache.set(user.id, pending);
    pending.catch(() => cache.delete(user.id));
  }
  return pending;
}

export async function sessionCookies(user: E2EUser, baseURL: string): Promise<BrowserCookie[]> {
  const cookies = await authCookies(user);
  return cookies.map((c) => ({ name: c.name, value: c.value, url: baseURL, sameSite: "Lax", httpOnly: false, secure: false }));
}

/** Forget a cached session (after a test signs the user out, which revokes it). */
export function forgetSession(userId: string): void {
  cache.delete(userId);
}
