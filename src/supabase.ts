import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Public project config for Elevate+ (Supabase project nuspqgchteggiwhjszir).
// Read from the build-time env vars first (set in the Vercel dashboard),
// falling back to the public values so local development still works.
// The anon key is public by design: every read and write still goes through
// Supabase Auth and Row Level Security with the signed-in admin's session.
// No service-role key exists in this app.
export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL ??
  "https://nuspqgchteggiwhjszir.supabase.co";
export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ??
  "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im51c3BxZ2NodGVnZ2l3aGpzemlyIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTUzNTUzNTYsImV4cCI6MjExMDkzMTM1Nn0.KJIjvIKNnF6qZ-fmKPELUZX4MfrJOVjRg7rvKKRxp3Y";

let client: SupabaseClient | null = null;

export function supabase(): SupabaseClient {
  if (!client) {
    client = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        storageKey: "elevate-admin-portal-auth",
      },
    });
  }
  return client;
}

export type Profile = {
  id: string;
  email: string;
  full_name: string | null;
  display_name: string | null;
  role: string;
  is_suspended: boolean;
  created_at: string;
};

export function displayName(p: {
  display_name: string | null;
  full_name: string | null;
  email: string;
}): string {
  return p.display_name?.trim() || p.full_name?.trim() || p.email;
}

export function fmtMMK(n: number): string {
  return `${Math.round(n).toLocaleString("en-US")} MMK`;
}

export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleString("en-GB", {
    timeZone: "Asia/Yangon",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

export function fmtDate(iso: string | null | undefined): string {
  if (!iso) return "Not set";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "Not set";
  return d.toLocaleDateString("en-GB", {
    timeZone: "Asia/Yangon",
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

export function monthKey(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "unknown";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Yangon",
    year: "numeric",
    month: "2-digit",
  }).formatToParts(d);
  const year = parts.find((p) => p.type === "year")?.value ?? "0000";
  const month = parts.find((p) => p.type === "month")?.value ?? "00";
  return `${year}-${month}`;
}

export function monthLabel(key: string): string {
  if (key === "unknown") return "Unknown month";
  const [y = "1970", m = "1"] = key.split("-");
  const d = new Date(Number(y), Number(m) - 1, 1);
  return d.toLocaleDateString("en-GB", { month: "long", year: "numeric" });
}

export function downloadCsv(filename: string, rows: string[][]): void {
  const escape = (v: string) =>
    /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v;
  const csv = rows.map((r) => r.map(escape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export async function getProofUrl(
  sb: SupabaseClient,
  path: string,
): Promise<{ url: string } | { error: string }> {
  const { data, error } = await sb.storage
    .from("subscription-payment-proofs")
    .createSignedUrl(path, 60);
  if (error || !data?.signedUrl) {
    return { error: error?.message ?? "Could not create a signed URL." };
  }
  return { url: data.signedUrl };
}

export type QueryFail = { error: string };
export function isFail<T>(v: T | QueryFail): v is QueryFail {
  return (
    typeof v === "object" &&
    v !== null &&
    "error" in v &&
    Object.keys(v).length === 1
  );
}
