import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { api } from "../api";
import { SUPABASE_ANON_KEY, SUPABASE_URL, fmtDateTime } from "../supabase";
import { EmptyState, Notice, RefreshButton, SectionTitle } from "../ui";

async function loadSupabaseHealth(sb: SupabaseClient) {
  const started = Date.now();
  let authOk = false;
  let authError: string | null = null;
  try {
    const res = await fetch(`${SUPABASE_URL}/auth/v1/health`, {
      headers: { apikey: SUPABASE_ANON_KEY },
    });
    authOk = res.ok;
    if (!res.ok) authError = `Auth health returned HTTP ${res.status}`;
  } catch (err) {
    authError = err instanceof Error ? err.message : String(err);
  }
  const authMs = Date.now() - started;

  const tables = [
    "profiles",
    "tutor_profiles",
    "bookings",
    "subscriptions",
    "subscription_payments",
    "subscription_plans",
    "contact_messages",
    "announcements",
  ];
  const counts = await Promise.all(
    tables.map(async (table) => {
      const idCol = table === "tutor_profiles" ? "profile_id" : "id";
      const { count, error } = await sb
        .from(table)
        .select(idCol, { count: "exact", head: true });
      return {
        table,
        count: error ? null : (count ?? 0),
        error: error ? error.message : null,
      };
    }),
  );
  return { ranAt: new Date().toISOString(), authOk, authError, authMs, counts };
}

function PassFail({ ok, label }: { ok: boolean; label: string }) {
  return (
    <span
      className={`inline-block rounded-full px-2.5 py-1 text-xs font-bold ${
        ok
          ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100"
          : "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100"
      }`}
    >
      {label}
    </span>
  );
}

export function HealthTab({ sb }: { sb: SupabaseClient }) {
  const site = useQuery({
    queryKey: ["site-checks"],
    queryFn: () => api.runSiteChecks({}),
    staleTime: 0,
  });
  const supa = useQuery({
    queryKey: ["supabase-health"],
    queryFn: () => loadSupabaseHealth(sb),
    staleTime: 0,
  });

  const rerun = () => {
    void site.refetch();
    void supa.refetch();
  };
  const busy = site.isFetching || supa.isFetching;

  return (
    <div className="space-y-8">
      <section>
        <SectionTitle
          title="Website checks"
          sub="Fetched live from this portal's server, because the site itself sends no CORS headers a browser could read."
          right={<RefreshButton onClick={rerun} busy={busy} label="Run health checks again" />}
        />
        {site.isPending ? (
          <p className="text-sm text-[var(--dim)]">Running checks...</p>
        ) : site.isError ? (
          <Notice kind="error">
            The check runner failed:{" "}
            {site.error instanceof Error ? site.error.message : "unknown error"}.
            Tap Refresh to run it again.
          </Notice>
        ) : (
          <>
            <p className="mb-3 text-sm text-[var(--dim)]">
              Ran at {fmtDateTime(site.data.ranAt)} (Yangon time)
            </p>
            <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
              {site.data.checks.map((c) => (
                <li key={c.path} className="flex items-center gap-3 py-3.5">
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-base font-medium text-[var(--text)]">
                      {c.label}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {c.path} · expected {c.expect}
                      {c.status != null ? ` · got ${c.status}` : ""}
                      {c.location ? ` · to ${c.location.replace("https://elevate-plus.vercel.app", "")}` : ""}
                      {` · ${c.ms} ms`}
                      {c.error ? ` · ${c.error}` : ""}
                    </p>
                  </div>
                  <PassFail ok={c.ok} label={c.ok ? "PASS" : "FAIL"} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section>
        <SectionTitle
          title="Supabase checks"
          sub="Project nuspqgchteggiwhjszir, read with your signed-in admin session, so Row Level Security applies exactly as it does on the live site."
        />
        {supa.isPending ? (
          <p className="text-sm text-[var(--dim)]">Checking Supabase...</p>
        ) : supa.isError ? (
          <Notice kind="error">
            Supabase check failed:{" "}
            {supa.error instanceof Error ? supa.error.message : "unknown error"}.
          </Notice>
        ) : (
          <>
            <p className="mb-3 text-sm text-[var(--dim)]">
              Ran at {fmtDateTime(supa.data.ranAt)} (Yangon time)
            </p>
            <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
              <li className="flex items-center gap-3 py-3.5">
                <div className="flex-1">
                  <p className="text-base font-medium text-[var(--text)]">
                    Auth service health
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    /auth/v1/health · {supa.data.authMs} ms
                    {supa.data.authError ? ` · ${supa.data.authError}` : ""}
                  </p>
                </div>
                <PassFail ok={supa.data.authOk} label={supa.data.authOk ? "PASS" : "FAIL"} />
              </li>
              {supa.data.counts.map((c) => (
                <li key={c.table} className="flex items-center gap-3 py-3.5">
                  <div className="flex-1">
                    <p className="text-base font-medium text-[var(--text)]">{c.table}</p>
                    <p className="text-sm text-[var(--dim)]">
                      {c.error
                        ? `Read failed: ${c.error}`
                        : `${c.count} rows readable by your session`}
                    </p>
                  </div>
                  <PassFail ok={!c.error} label={c.error ? "FAIL" : "PASS"} />
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section>
        <SectionTitle title="Production note" />
        <div className="rounded-2xl bg-[var(--surface)] px-5 py-4 text-sm leading-6 text-[var(--dim)]">
          <p>
            Current production deployment <strong className="text-[var(--text)]">CS24osnbj</strong>,
            Ready since 30 Nov 2026, 5:34 PM Yangon, serving
            elevate-plus.vercel.app.
          </p>
          <p className="mt-2">
            Supabase migrations 002, 003, 004 and 005 are live, including
            payment proof uploads (migration 005). Migration 006
            (admin_expenses) exists only as a local file and is not applied,
            which is why manual expenses in the Outcome sheet are stored on
            this device only.
          </p>
          <p className="mt-2">
            Known gap: no Elevate+ KBZPay receiving account exists in the
            site code, so no payment form anywhere can show where tutors
            should send money. Nothing here invents one.
          </p>
        </div>
        {site.data && supa.data ? null : (
          <div className="mt-4">
            <EmptyState>
              Checks run automatically when this tab opens. If a check fails,
              the row says so plainly, with the real error.
            </EmptyState>
          </div>
        )}
      </section>
    </div>
  );
}
