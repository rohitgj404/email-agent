export const CORE_ENV = [
  "NEXT_PUBLIC_SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "OPENAI_API_KEY",
  "APP_SECRET",
] as const;

export const SCHEDULE_ENV = ["CRON_SECRET"] as const;

export type AppEnv = {
  supabaseUrl: string;
  supabaseServiceKey: string;
  googleClientId: string;
  googleClientSecret: string;
  openaiKey: string;
  openaiModel: string;
  appSecret: string;
  cronSecret: string;
};

export function getEnv(): AppEnv {
  return {
    supabaseUrl: (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").trim(),
    supabaseServiceKey: (process.env.SUPABASE_SERVICE_ROLE_KEY ?? "").trim(),
    googleClientId: (process.env.GOOGLE_CLIENT_ID ?? "").trim(),
    googleClientSecret: (process.env.GOOGLE_CLIENT_SECRET ?? "").trim(),
    openaiKey: (process.env.OPENAI_API_KEY ?? "").trim(),
    openaiModel: (process.env.OPENAI_MODEL ?? "").trim() || "gpt-4o-mini",
    appSecret: (process.env.APP_SECRET ?? "").trim(),
    cronSecret: (process.env.CRON_SECRET ?? "").trim(),
  };
}

export function missingEnv(names: readonly string[]): string[] {
  return names.filter((name) => !(process.env[name] ?? "").trim());
}
