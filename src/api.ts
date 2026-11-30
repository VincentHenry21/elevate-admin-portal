// Typed client for the portal's own server endpoints (Vercel functions).
// runSiteChecks hits GET /api/health, which runs the five Elevate+
// production route checks on the server and requires the gate cookie.
// The change log is stored on this device only (localStorage): the Vercel
// deployment has no server database, and the site's own Supabase audit log
// still records every admin action through logAudit in data.ts.

export type SiteCheck = {
  path: string;
  label: string;
  expect: string;
  status: number | null;
  location: string | null;
  ms: number;
  ok: boolean;
  error: string | null;
};

export type SiteChecksResponse = {
  ranAt: string;
  checks: SiteCheck[];
};

async function readJsonError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: string };
    if (body && typeof body.error === "string") return body.error;
  } catch {
    // Fall through to the generic message.
  }
  return `Request failed (HTTP ${res.status}).`;
}

export async function runSiteChecks(): Promise<SiteChecksResponse> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(await readJsonError(res));
  return (await res.json()) as SiteChecksResponse;
}

export type ChangeLogEntry = {
  id: number;
  action: string;
  detail: string;
  created_at: string;
};

const CHANGE_LOG_KEY = "elevate-admin-portal-change-log";
const CHANGE_LOG_MAX = 200;

function readChangeLog(): ChangeLogEntry[] {
  try {
    const raw = localStorage.getItem(CHANGE_LOG_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (e): e is ChangeLogEntry =>
        typeof e === "object" &&
        e !== null &&
        typeof (e as ChangeLogEntry).id === "number" &&
        typeof (e as ChangeLogEntry).action === "string" &&
        typeof (e as ChangeLogEntry).created_at === "string",
    );
  } catch {
    return [];
  }
}

export async function logChange(entry: {
  action: string;
  detail: string;
}): Promise<{ id: number }> {
  const entries = readChangeLog();
  const next: ChangeLogEntry = {
    id: Date.now(),
    action: entry.action,
    detail: entry.detail,
    created_at: new Date().toISOString(),
  };
  entries.unshift(next);
  try {
    localStorage.setItem(
      CHANGE_LOG_KEY,
      JSON.stringify(entries.slice(0, CHANGE_LOG_MAX)),
    );
  } catch {
    // Storage full or unavailable: the Supabase audit log still has it.
  }
  return { id: next.id };
}

export async function listChangeLog({
  limit = 50,
}: {
  limit?: number;
}): Promise<{ entries: ChangeLogEntry[] }> {
  return { entries: readChangeLog().slice(0, limit) };
}

// Same call shape the tabs already use.
export const api = {
  runSiteChecks: (_args: Record<string, never>): Promise<SiteChecksResponse> =>
    runSiteChecks(),
  logChange,
  listChangeLog,
};
