import { useMemo, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { loadIncome } from "../data";
import {
downloadCsv,
fmtDate,
fmtMMK,
getProofUrl,
monthKey,
monthLabel,
} from "../supabase";
import {
EmptyState,
Notice,
RefreshButton,
SectionTitle,
StatusPill,
inputCls,
selectCls,
} from "../ui";

type SortKey = "date" | "amount";

export function IncomeTab({ sb }: { sb: SupabaseClient }) {
  const income = useQuery({
    queryKey: ["income"],
    queryFn: () => loadIncome(sb),
    staleTime: 0,
  });
  const [typeFilter, setTypeFilter] = useState("all");
  const [monthFilter, setMonthFilter] = useState("all");
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<1 | -1>(-1);
  const [proofError, setProofError] = useState<string | null>(null);
  const [proofBusy, setProofBusy] = useState<string | null>(null);

  const data = income.data;

  const months = useMemo(() => {
    if (!data) return [] as string[];
    const set = new Set<string>();
    for (const p of data.payments) set.add(monthKey(p.created_at));
    for (const b of data.bookings) set.add(monthKey(b.created_at));
    return [...set].sort().reverse();
  }, [data]);

  const matchesMonth = (iso: string) =>
    monthFilter === "all" || monthKey(iso) === monthFilter;
  const matchesSearch = (text: string) =>
    search.trim() === "" ||
    text.toLowerCase().includes(search.trim().toLowerCase());

  const payments = useMemo(() => {
    if (!data) return [];
    const rows = data.payments.filter(
      (p) =>
        (typeFilter === "all" || typeFilter === "subscription") &&
        matchesMonth(p.created_at) &&
        matchesSearch(
          `${p.tutorName} ${p.planLabel} ${p.payment_reference ?? ""} ${p.status}`,
        ),
    );
    rows.sort((a, b) =>
      sortKey === "date"
        ? sortDir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        : sortDir * (a.amount_mmk - b.amount_mmk),
    );
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, typeFilter, monthFilter, search, sortKey, sortDir]);

  const bookings = useMemo(() => {
    if (!data) return [];
    const rows = data.bookings.filter(
      (b) =>
        (typeFilter === "all" || typeFilter === "booking") &&
        matchesMonth(b.created_at) &&
        matchesSearch(
          `${b.tutorName} ${b.studentName} ${b.payment_reference ?? ""} ${b.status}`,
        ),
    );
    rows.sort((a, b) =>
      sortKey === "date"
        ? sortDir * (new Date(a.created_at).getTime() - new Date(b.created_at).getTime())
        : sortDir * (a.price_mmk - b.price_mmk),
    );
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, typeFilter, monthFilter, search, sortKey, sortDir]);

  const verifiedTotal = payments
    .filter((p) => p.status === "verified")
    .reduce((a, p) => a + p.amount_mmk, 0);
  const pendingTotal = payments
    .filter((p) => p.status === "pending_verification")
    .reduce((a, p) => a + p.amount_mmk, 0);
  const bookingsTotal = bookings.reduce((a, b) => a + b.price_mmk, 0);

  const openProof = async (paymentId: string, path: string) => {
    setProofError(null);
    setProofBusy(paymentId);
    const res = await getProofUrl(sb, path);
    setProofBusy(null);
    if ("error" in res) {
      setProofError(`Receipt could not be opened: ${res.error}`);
      return;
    }
    window.open(res.url, "_blank", "noopener");
  };

  const exportCsv = () => {
    const rows: string[][] = [
      ["date", "payer", "type", "amount_mmk", "status", "reference"],
      ...payments.map((p) => [
        p.created_at,
        p.tutorName,
        `Subscription · ${p.planLabel}`,
        String(p.amount_mmk),
        p.status,
        p.payment_reference ?? "",
      ]),
      ...bookings.map((b) => [
        b.created_at,
        `${b.studentName} to ${b.tutorName}`,
        "Lesson booking (direct, not platform income)",
        String(b.price_mmk),
        b.status,
        b.payment_reference ?? "",
      ]),
    ];
    downloadCsv("elevate-income.csv", rows);
  };

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 1 ? -1 : 1));
    } else {
      setSortKey(key);
      setSortDir(-1);
    }
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Income sheet"
        sub={
          data
            ? `Read live at ${new Date(data.readAt).toLocaleString("en-GB", { timeZone: "Asia/Yangon" })}. Platform income is verified subscription payments only.`
            : "Reading live rows from Supabase."
        }
        right={
          <RefreshButton
            onClick={() => void income.refetch()}
            busy={income.isFetching}
            label="Refresh income sheet"
          />
        }
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Type</span>
          <select
            aria-label="Filter income by type"
            className={selectCls}
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
          >
            <option value="all">All types</option>
            <option value="subscription">Subscription payments</option>
            <option value="booking">Lesson bookings</option>
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Month</span>
          <select
            aria-label="Filter income by month"
            className={selectCls}
            value={monthFilter}
            onChange={(e) => setMonthFilter(e.target.value)}
          >
            <option value="all">All months</option>
            {months.map((m) => (
              <option key={m} value={m}>
                {monthLabel(m)}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Search</span>
          <input
            aria-label="Search income rows"
            className={inputCls}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Name, plan, reference, status"
          />
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => toggleSort("date")}
          aria-label="Sort by date"
          className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--text)]"
        >
          Sort by date {sortKey === "date" ? (sortDir === -1 ? "↓" : "↑") : ""}
        </button>
        <button
          type="button"
          onClick={() => toggleSort("amount")}
          aria-label="Sort by amount"
          className="min-h-10 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--text)]"
        >
          Sort by amount {sortKey === "amount" ? (sortDir === -1 ? "↓" : "↑") : ""}
        </button>
        <button
          type="button"
          onClick={exportCsv}
          aria-label="Export income sheet as CSV"
          className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white"
        >
          Export CSV
        </button>
      </div>

      {proofError ? <Notice kind="error">{proofError}</Notice> : null}
      {income.isPending ? (
        <p className="text-sm text-[var(--dim)]">Reading income rows...</p>
      ) : income.isError ? (
        <Notice kind="error">
          Income read failed:{" "}
          {income.error instanceof Error ? income.error.message : "unknown error"}.
        </Notice>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-2xl bg-[var(--surface)] px-5 py-4">
              <p className="text-sm text-[var(--dim)]">Verified subscription income (filtered)</p>
              <p className="font-display mt-1 text-2xl font-bold text-[var(--text)]">
                {fmtMMK(verifiedTotal)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--surface)] px-5 py-4">
              <p className="text-sm text-[var(--dim)]">Pending verification (filtered)</p>
              <p className="font-display mt-1 text-2xl font-bold text-[var(--text)]">
                {fmtMMK(pendingTotal)}
              </p>
            </div>
            <div className="rounded-2xl bg-[var(--surface)] px-5 py-4">
              <p className="text-sm text-[var(--dim)]">
                Lesson bookings (filtered, not platform income)
              </p>
              <p className="font-display mt-1 text-2xl font-bold text-[var(--text)]">
                {fmtMMK(bookingsTotal)}
              </p>
            </div>
          </div>

          <section>
            <h3 className="font-display mb-2 text-lg font-semibold text-[var(--text)]">
              Subscription payments
            </h3>
            {data?.paymentsError ? (
              <Notice kind="error">
                subscription_payments could not be read: {data.paymentsError}
              </Notice>
            ) : payments.length === 0 ? (
              <EmptyState>
                No subscription payments match. When a tutor pays for a plan,
                the row appears here exactly as stored in Supabase.
              </EmptyState>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
                {payments.map((p) => (
                  <li key={p.id} className="py-3.5">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="truncate text-base font-medium text-[var(--text)]">
                          {p.tutorName}
                        </p>
                        <p className="text-sm text-[var(--dim)]">
                          {fmtDate(p.created_at)} · {p.planLabel} ·{" "}
                          {p.payment_method ?? "method not recorded"}
                          {p.payment_reference ? ` · ref ${p.payment_reference}` : " · no reference"}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-display text-base font-bold text-[var(--text)]">
                          {fmtMMK(p.amount_mmk)}
                        </p>
                        <StatusPill status={p.status} />
                      </div>
                    </div>
                    {p.proof_storage_path ? (
                      <button
                        type="button"
                        onClick={() => void openProof(p.id, p.proof_storage_path as string)}
                        aria-label={`View receipt proof for payment by ${p.tutorName}`}
                        className="mt-2 min-h-9 rounded-full border border-[var(--border)] px-3 text-sm font-medium text-[var(--accent-strong)]"
                      >
                        {proofBusy === p.id ? "Opening..." : "View receipt (60 second link)"}
                      </button>
                    ) : (
                      <p className="mt-1 text-sm text-[var(--dim)]">No receipt attached.</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section>
            <h3 className="font-display mb-2 text-lg font-semibold text-[var(--text)]">
              Lesson bookings
            </h3>
            <p className="mb-2 text-sm leading-6 text-[var(--dim)]">
              Booking prices are agreed between student and tutor and paid
              directly. They are shown for visibility and are never added to
              platform income.
            </p>
            {data?.bookingsError ? (
              <Notice kind="error">bookings could not be read: {data.bookingsError}</Notice>
            ) : bookings.length === 0 ? (
              <EmptyState>No lesson bookings match the current filters.</EmptyState>
            ) : (
              <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
                {bookings.map((b) => (
                  <li key={b.id} className="flex items-start justify-between gap-3 py-3.5">
                    <div className="min-w-0">
                      <p className="truncate text-base font-medium text-[var(--text)]">
                        {b.studentName} → {b.tutorName}
                      </p>
                      <p className="text-sm text-[var(--dim)]">
                        {fmtDate(b.created_at)} · lesson on {fmtDate(b.starts_at)} ·
                        payment {b.payment_status.replace(/_/g, " ")}
                        {b.payment_reference ? ` · ref ${b.payment_reference}` : ""}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-display text-base font-bold text-[var(--text)]">
                        {fmtMMK(b.price_mmk)}
                      </p>
                      <StatusPill status={b.status} />
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
