import { useEffect, useState, type FormEvent } from "react";
import type { Session } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import {
displayName,
supabase,
type Profile,
} from "./supabase";
import {
  fetchGateStatus,
  lockGate,
  unlockGate,
  type GateStatus,
} from "./gate";
import { HealthTab } from "./tabs/HealthTab";
import { KpiTab } from "./tabs/KpiTab";
import { IncomeTab } from "./tabs/IncomeTab";
import { OutcomeTab } from "./tabs/OutcomeTab";
import { ControlsTab } from "./tabs/ControlsTab";
import { Field, Notice, inputCls } from "./ui";

type TabKey = "health" | "kpis" | "income" | "outcome" | "controls";

const TABS: Array<{ key: TabKey; label: string }> = [
  { key: "health", label: "Health" },
  { key: "kpis", label: "KPIs" },
  { key: "income", label: "Income" },
  { key: "outcome", label: "Outcome" },
  { key: "controls", label: "Controls" },
];

function SignInForm() {
  const sb = supabase();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!email.trim()) return setError("Enter the admin email address.");
    if (!password) return setError("Enter the account password.");
    setBusy(true);
    const { error: signInError } = await sb.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    setBusy(false);
    if (signInError) {
      setError(`Sign-in failed: ${signInError.message}`);
    }
  };

  return (
    <main className="mx-auto w-full max-w-md px-5 pb-10 pt-14">
      <p className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">
        Elevate+ Admin
      </p>
      <p className="mt-2 text-base leading-6 text-[var(--dim)]">
        Sign in with the Elevate+ founder account to open the portal.
      </p>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label="Email">
          <input
            type="email"
            autoComplete="email"
            aria-label="Admin email address"
            className={inputCls}
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
          />
        </Field>
        <Field label="Password">
          <input
            type="password"
            autoComplete="current-password"
            aria-label="Account password"
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Your Elevate+ password"
          />
        </Field>
        {error ? <Notice kind="error">{error}</Notice> : null}
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-base font-semibold text-white"
        >
          {busy ? "Signing in..." : "Sign in"}
        </button>
      </form>
      <p className="mt-6 text-sm leading-6 text-[var(--dim)]">
        Admin access needs the founder account with the super_admin role on
        Elevate+. Other accounts can sign in to the main site, but this
        portal will not show them any admin data. Nothing is visible here
        before sign-in.
      </p>
    </main>
  );
}

function GateScreen({ onUnlock }: { onUnlock: () => void }) {
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!password) return setError("Enter the admin portal password.");
    setBusy(true);
    const result = await unlockGate(password);
    setBusy(false);
    if (result.ok) {
      setPassword("");
      onUnlock();
    } else {
      setError(result.message);
    }
  };

  return (
    <main className="mx-auto w-full max-w-md px-5 pb-10 pt-14">
      <p className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">
        Elevate+ Admin
      </p>
      <p className="mt-2 text-base leading-6 text-[var(--dim)]">
        Enter the admin portal password to open the portal. The password is
        checked on the server, and nothing else loads until it passes.
      </p>
      <form onSubmit={submit} className="mt-8 space-y-4">
        <Field label="Admin portal password">
          <input
            type="password"
            autoComplete="current-password"
            aria-label="Admin portal password"
            className={inputCls}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Admin portal password"
          />
        </Field>
        {error ? <Notice kind="error">{error}</Notice> : null}
        <button
          type="submit"
          disabled={busy}
          className="min-h-12 w-full rounded-xl bg-[var(--accent)] px-4 text-base font-semibold text-white"
        >
          {busy ? "Checking..." : "Unlock portal"}
        </button>
      </form>
      <p className="mt-6 text-sm leading-6 text-[var(--dim)]">
        After the gate, sign in with the Elevate+ founder account to see admin
        data. The gate alone opens nothing.
      </p>
    </main>
  );
}

function GateNotConfigured() {
  return (
    <main className="mx-auto w-full max-w-md px-5 pb-10 pt-14">
      <p className="font-display text-3xl font-bold tracking-tight text-[var(--text)]">
        Elevate+ Admin
      </p>
      <p className="mt-2 text-base leading-6 text-[var(--dim)]">
        The admin portal password is not set on the server yet.
      </p>
      <div className="mt-8">
        <Notice kind="info">
          Set ADMIN_PORTAL_PASSWORD in the Vercel dashboard (Project
          Settings, Environment Variables, Production scope), then redeploy.
          The portal stays closed until the password exists.
        </Notice>
      </div>
    </main>
  );
}

export function App() {
  const sb = supabase();
  const [gate, setGate] = useState<GateStatus>({ state: "loading" });
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [tab, setTab] = useState<TabKey>("health");

  useEffect(() => {
    let mounted = true;
    void fetchGateStatus().then((next) => {
      if (mounted) setGate(next);
    });
    return () => {
      mounted = false;
    };
  }, []);

  useEffect(() => {
    let mounted = true;
    void sb.auth.getSession().then(({ data }) => {
      if (mounted) setSession(data.session);
    });
    const { data: sub } = sb.auth.onAuthStateChange((_event, next) => {
      setSession(next);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [sb]);

  const userId = session?.user?.id;
  const profileQuery = useQuery({
    queryKey: ["profile", userId],
    enabled: Boolean(userId),
    queryFn: async (): Promise<{ profile: Profile | null; error: string | null }> => {
      const { data, error } = await sb
        .from("profiles")
        .select("id, email, full_name, display_name, role, is_suspended, created_at")
        .eq("id", userId as string)
        .maybeSingle();
      if (error) return { profile: null, error: error.message };
      return { profile: (data as Profile | null) ?? null, error: null };
    },
  });

  if (gate.state === "loading") {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <main className="px-5 pt-16 text-center">
          <p className="text-sm text-[var(--dim)]">Checking the portal gate...</p>
        </main>
      </div>
    );
  }

  if (gate.state === "not-configured") {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <GateNotConfigured />
      </div>
    );
  }

  if (gate.state === "locked") {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <GateScreen onUnlock={() => setGate({ state: "unlocked" })} />
      </div>
    );
  }

  if (session === undefined) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <main className="px-5 pt-16 text-center">
          <p className="text-sm text-[var(--dim)]">Checking your session...</p>
        </main>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="min-h-screen bg-[var(--bg)]">
        <SignInForm />
      </div>
    );
  }

  const profile = profileQuery.data?.profile ?? null;

  return (
    <div className="min-h-screen bg-[var(--bg)]">
      <header className="sticky top-0 z-40 border-b border-[var(--border)] bg-[var(--bg)] pt-safe">
        <div className="mx-auto flex w-full max-w-3xl items-center gap-3 px-4 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-display truncate text-base font-bold text-[var(--text)]">
              Elevate+ Admin
            </p>
            <p className="truncate text-xs text-[var(--dim)]">
              {profile
                ? `${displayName(profile)} · ${profile.role.replace(/_/g, " ")}`
                : (session.user.email ?? "")}
            </p>
          </div>
          <button
            type="button"
            aria-label="Lock the admin portal"
            onClick={() => {
              void lockGate().then(() => setGate({ state: "locked" }));
            }}
            className="min-h-10 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--text)]"
          >
            Lock
          </button>
          <button
            type="button"
            aria-label="Sign out of the admin portal"
            onClick={() => void sb.auth.signOut()}
            className="min-h-10 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--text)]"
          >
            Sign out
          </button>
        </div>
        <nav aria-label="Admin portal sections" className="mx-auto w-full max-w-3xl px-4 pb-3">
          <div className="grid grid-cols-5 gap-1 rounded-2xl bg-[var(--surface)] p-1">
            {TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                aria-label={`Open ${t.label} tab`}
                aria-pressed={tab === t.key}
                onClick={() => setTab(t.key)}
                className={`min-h-11 rounded-xl text-sm font-semibold ${
                  tab === t.key
                    ? "bg-[var(--accent)] text-white"
                    : "text-[var(--dim)]"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </nav>
      </header>

      <main className="mx-auto w-full max-w-3xl px-4 pb-12 pt-5">
        {profileQuery.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading your admin profile...</p>
        ) : profileQuery.data?.error ? (
          <Notice kind="error">
            Your profile could not be read from Supabase: {profileQuery.data.error}.
            The portal shows nothing rather than guessing your role.
          </Notice>
        ) : !profile ? (
          <Notice kind="error">
            No Elevate+ profile exists for this account, so it has no admin
            role. Sign out and use the founder account.
          </Notice>
        ) : profile.role !== "super_admin" ? (
          <div className="space-y-4">
            <Notice kind="error">
              This account is signed in as {profile.role.replace(/_/g, " ")},
              not super_admin. The KPI dashboard and controls are not shown,
              because Row Level Security would silently return empty results
              and this portal will not present those as real zeros.
            </Notice>
            <p className="text-sm leading-6 text-[var(--dim)]">
              Sign out above and sign back in with the founder account
              (henryvincent383@gmail.com) to use the portal.
            </p>
          </div>
        ) : profile.is_suspended ? (
          <Notice kind="error">
            This admin account is suspended on Elevate+, so the portal stays
            closed for it.
          </Notice>
        ) : tab === "health" ? (
          <HealthTab sb={sb} />
        ) : tab === "kpis" ? (
          <KpiTab sb={sb} />
        ) : tab === "income" ? (
          <IncomeTab sb={sb} />
        ) : tab === "outcome" ? (
          <OutcomeTab sb={sb} />
        ) : (
          <ControlsTab sb={sb} profile={profile} />
        )}
      </main>
    </div>
  );
}
