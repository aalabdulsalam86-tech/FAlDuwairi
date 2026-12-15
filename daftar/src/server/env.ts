import "server-only";
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_URL: z.string().url(),
  NEXT_PUBLIC_SUPABASE_ANON_KEY: z.string().min(20),
  SUPABASE_SERVICE_ROLE_KEY: z.string().min(20).optional(),
  NEXT_PUBLIC_APP_URL: z.string().url().default("http://localhost:3000"),
  STORAGE_BUCKET: z.string().default("daftar-private"),
  CRON_SECRET: z.string().min(16).optional(),
  PUBLIC_LINK_SECRET: z.string().min(32).optional(),
  EMAIL_PROVIDER: z.enum(["console", "resend"]).default("console"),
  RESEND_API_KEY: z.string().optional(),
  EMAIL_FROM: z.string().default("Daftar <no-reply@example.com>"),
  SUPPORT_EMAIL: z.string().email().optional(),
  BILLING_PROVIDER: z.enum(["sandbox", "myfatoorah", "tap"]).default("sandbox"),
  BILLING_WEBHOOK_SECRET: z.string().min(16).optional(),
  /** Allows the simulated checkout on a production build (staging only). */
  BILLING_SANDBOX_ALLOWED: z.enum(["true", "false"]).optional(),
  MYFATOORAH_API_KEY: z.string().optional(),
  MYFATOORAH_BASE_URL: z.string().url().default("https://apitest.myfatoorah.com"),
  TAP_SECRET_KEY: z.string().optional(),
  PDF_CHROMIUM_PATH: z.string().optional(),
  SENTRY_DSN: z.string().url().optional(),
  DEMO_ENABLED: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (!cached) {
    // Empty values in .env files mean "not set".
    const raw = Object.fromEntries(Object.entries(process.env).filter(([, v]) => v !== undefined && v !== ""));
    const parsed = schema.safeParse(raw);
    if (!parsed.success) {
      const issues = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
      throw new Error(`Invalid environment configuration: ${issues}`);
    }
    cached = parsed.data;
  }
  return cached;
}
