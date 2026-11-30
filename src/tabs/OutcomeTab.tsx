import { useMemo, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import {
loadBookings,
loadExpiredSubscriptions,
loadPayments,
} from "../data";
import { fmtDate, fmtMMK, monthKey, monthLabel } from "../supabase";
import {
ConfirmDialog,
EmptyState,
Field,
Notice,
RefreshButton,
SectionTitle,
StatusPill,
inputCls,
} from "../ui";

type DeviceExpense = {
  id: string;
  date: string;
  label: string;
  amount: number;
  note: string;
};

const STORAGE_KEY = "elevate-admin-portal-device-expenses-v1";

function readExpenses(): DeviceExpense[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as DeviceExpense[];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveExpenses(rows: DeviceExpense[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rows));
  } catch {
    // Storage full or blocked; the form reports state in memory regardless.
  }
}

export function OutcomeTab({ sb }: { sb: SupabaseClient }) {
  const cancelled = useQuery({
    queryKey: ["outcome-cancelled"],
    queryFn: () => loadBookings(sb, { status: "cancelled" }),
    staleTime: 0,
  });
  const refunded = useQuery({
    queryKey: ["outcome-refunded"],
    queryFn: () => loadBookings(sb, { paymentStatus: "refund_arranged_directly" }),
    staleTime: 0,
  });
  const expired = useQuery({
    queryKey: ["outcome-expired"],
    queryFn: () => loadExpiredSubscriptions(sb),
    staleTime: 0,
  });
  const payments = useQuery({
    queryKey: ["income-payments-for-net"],
    queryFn: () => loadPayments(sb),
    staleTime: 0,
  });

  const [expenses, setExpenses] = useState<DeviceExpense[]>(readExpenses);
  const [date, setDate] = useState(() =>
    new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Yangon" }),
  );
  const [label, setLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DeviceExpense | null>(null);

  const refundedIds = useMemo(
    () => new Set((refunded.data?.bookings ?? []).map((b) => b.id)),
    [refunded.data],
  );
  const cancelledOnly = (cancelled.data?.bookings ?? []).filter(
    (b) => !refundedIds.has(b.id),
  );
  const refundedRows = refunded.data?.bookings ?? [];
  const expiredRows = expired.data?.rows ?? [];

  const refundsTotal = refundedRows.reduce((a, b) => a + b.price_mmk, 0);
  const expensesTotal = expenses.reduce((a, e) => a + e.amount, 0);
  const cashOut = refundsTotal + expensesTotal;
  const cancelledTotal = cancelledOnly.reduce((a, b) => a + b.price_mmk, 0);
  const expiredTotal = expiredRows.reduce((a, r) => a + r.planPrice, 0);
  const verifiedIncome = (payments.data?.payments ?? [])
    .filter((p) => p.status === "verified")
    .reduce((a, p) => a + p.amount_mmk, 0);
  const net = verifiedIncome - cashOut;

  const monthly = useMemo(() => {
    const map = new Map<string, number>();
    const add = (iso: string, amt: number) => {
      const k = monthKey(iso);
      map.set(k, (map.get(k) ?? 0) + amt);
    };
    for (const b of refundedRows) add(b.created_at, b.price_mmk);
    for (const e of expenses) add(`${e.date}T00:00:00+06:30`, e.amount);
    for (const b of cancelledOnly) add(b.created_at, b.price_mmk);
    for (const r of expiredRows) add(r.ends_at ?? r.created_at, r.planPrice);
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [refundedRows, expenses, cancelledOnly, expiredRows]);

  const refreshAll = () => {
    void cancelled.refetch();
    void refunded.refetch();
    void expired.refetch();
    void payments.refetch();
  };

  const submitExpense = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const amt = Number(amount);
    if (!date) return setFormError("Pick the expense date.");
    if (!label.trim()) return setFormError("Give the expense a label.");
    if (!Number.isFinite(amt) || amt <= 0)
      return setFormError("Enter an amount above 0 MMK.");
    const row: DeviceExpense = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      date,
      label: label.trim(),
      amount: Math.round(amt),
      note: note.trim(),
    };
    const next = [row, ...expenses];
    setExpenses(next);
    saveExpenses(next);
    setLabel("");
    setAmount("");
    setNote("");
  };

  const confirmDelete = () => {
    if (!deleteTarget) return;
    const next = expenses.filter((x) => x.id !== deleteTarget.id);
    setExpenses(next);
    saveExpenses(next);
    setDeleteTarget(null);
  };

  return (
    <div className="space-y-8">
      <SectionTitle
        title="Outcome sheet"
        sub="Real rows from Supabase, plus manual expenses stored on this device only."
        right={
          <RefreshButton
            onClick={refreshAll}
            busy={
              cancelled.isFetching || refunded.isFetching || expired.isFetching
            }
            label="Refresh outcome sheet"
          />
        }
      />

      <section className="rounded-2xl bg-[var(--surface)] px-5 py-5">
        <p className="text-sm font-medium text-[var(--dim)]">Net position</p>
        <p className="font-display mt-1 text-3xl font-bold tracking-tight text-[var(--text)]">
          {fmtMMK(net)}
        </p>
        <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
          Formula: net = verified subscription income ({fmtMMK(verifiedIncome)})
          minus cash out ({fmtMMK(cashOut)}), where cash out = refunded
          bookings ({fmtMMK(refundsTotal)}) plus device expenses (
          {fmtMMK(expensesTotal)}).
        </p>
        <p className="mt-1 text-sm leading-6 text-[var(--dim)]">
          Cancelled bookings ({fmtMMK(cancelledTotal)}) and expired
          subscriptions ({fmtMMK(expiredTotal)}) are listed below as value
          that never completed. They are not subtracted above, because no
          platform cash moved for them: lesson money is paid directly to
          tutors, and an expired subscription is income that stopped, not
          money paid out.
        </p>
        {payments.data?.error ? (
          <div className="mt-3">
            <Notice kind="error">
              Verified income could not be read ({payments.data.error}), so
              the net figure above is incomplete.
            </Notice>
          </div>
        ) : null}
      </section>

      {monthly.length > 0 ? (
        <section>
          <SectionTitle title="By month" sub="All outcome rows grouped by Yangon calendar month, refunds and expenses plus cancelled and expired value." />
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {monthly.map(([key, total]) => (
              <li key={key} className="flex items-center justify-between py-3">
                <span className="text-base text-[var(--text)]">{monthLabel(key)}</span>
                <span className="font-display text-lg font-semibold text-[var(--text)]">
                  {fmtMMK(total)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h3 className="font-display mb-2 text-lg font-semibold text-[var(--text)]">
          Refunded bookings
        </h3>
        {refunded.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading...</p>
        ) : refunded.data?.error ? (
          <Notice kind="error">Refunded bookings could not be read: {refunded.data.error}</Notice>
        ) : refundedRows.length === 0 ? (
          <EmptyState>
            No bookings carry the refund arranged directly payment status.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {refundedRows.map((b) => (
              <li key={b.id} className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-base font-medium text-[var(--text)]">
                    {b.studentName} → {b.tutorName}
                  </p>
                  <p className="text-sm text-[var(--dim)]">
                    {fmtDate(b.created_at)} · refund arranged directly between
                    student and tutor
                  </p>
                </div>
                <p className="font-display text-base font-bold text-[var(--text)]">
                  {fmtMMK(b.price_mmk)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="font-display mb-2 text-lg font-semibold text-[var(--text)]">
          Cancelled bookings
        </h3>
        {cancelled.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading...</p>
        ) : cancelled.data?.error ? (
          <Notice kind="error">Cancelled bookings could not be read: {cancelled.data.error}</Notice>
        ) : cancelledOnly.length === 0 ? (
          <EmptyState>No cancelled bookings right now.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {cancelledOnly.map((b) => (
              <li key={b.id} className="py-3.5">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-medium text-[var(--text)]">
                      {b.studentName} → {b.tutorName}
                    </p>
                    <p className="text-sm text-[var(--dim)]">
                      {fmtDate(b.created_at)} · lesson was on {fmtDate(b.starts_at)}
                      {b.cancel_reason ? ` · reason: ${b.cancel_reason}` : ""}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-display text-base font-bold text-[var(--text)]">
                      {fmtMMK(b.price_mmk)}
                    </p>
                    <StatusPill status={b.status} />
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <h3 className="font-display mb-2 text-lg font-semibold text-[var(--text)]">
          Expired subscriptions
        </h3>
        {expired.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading...</p>
        ) : expired.data?.error ? (
          <Notice kind="error">Expired subscriptions could not be read: {expired.data.error}</Notice>
        ) : expiredRows.length === 0 ? (
          <EmptyState>No expired subscriptions right now.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {expiredRows.map((r) => (
              <li key={r.id} className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-base font-medium text-[var(--text)]">{r.tutorName}</p>
                  <p className="text-sm text-[var(--dim)]">
                    {r.planLabel} · ended {fmtDate(r.ends_at)}
                  </p>
                </div>
                <p className="font-display text-base font-bold text-[var(--text)]">
                  {fmtMMK(r.planPrice)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle
          title="Manual expenses, this device only"
          sub="Stored in this browser on this device. They are not in Supabase and no one else sees them. Applying migration 006 (admin_expenses) to the live database will enable site-wide expense storage later."
        />
        <form onSubmit={submitExpense} className="space-y-3 rounded-2xl bg-[var(--surface)] px-5 py-5">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Date">
              <input
                type="date"
                aria-label="Expense date"
                className={inputCls}
                value={date}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
            <Field label="Amount (MMK)">
              <input
                type="number"
                inputMode="numeric"
                min={1}
                aria-label="Expense amount in MMK"
                className={inputCls}
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="50000"
              />
            </Field>
          </div>
          <Field label="Label">
            <input
              aria-label="Expense label"
              className={inputCls}
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="What was it for"
              maxLength={120}
            />
          </Field>
          <Field label="Note (optional)">
            <input
              aria-label="Expense note"
              className={inputCls}
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Anything worth remembering"
              maxLength={300}
            />
          </Field>
          {formError ? <Notice kind="error">{formError}</Notice> : null}
          <button
            type="submit"
            className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white"
          >
            Add expense on this device
          </button>
        </form>

        {expenses.length === 0 ? (
          <div className="mt-3">
            <EmptyState>No device expenses yet. Add the first one above.</EmptyState>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {expenses.map((e) => (
              <li key={e.id} className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-base font-medium text-[var(--text)]">{e.label}</p>
                  <p className="text-sm text-[var(--dim)]">
                    {fmtDate(`${e.date}T00:00:00+06:30`)}
                    {e.note ? ` · ${e.note}` : ""} · device only
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <p className="font-display text-base font-bold text-[var(--text)]">
                    {fmtMMK(e.amount)}
                  </p>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(e)}
                    aria-label={`Delete device expense ${e.label}`}
                    className="min-h-9 rounded-full border border-[var(--border)] px-3 text-sm font-medium text-[#C0392B]"
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {deleteTarget ? (
        <ConfirmDialog
          title="Delete this device expense?"
          body={`"${deleteTarget.label}" (${fmtMMK(deleteTarget.amount)}) will be removed from this device. It was never stored on the server, so it cannot be recovered.`}
          confirmLabel="Delete expense"
          danger
          busy={false}
          error={null}
          onConfirm={confirmDelete}
          onCancel={() => setDeleteTarget(null)}
        />
      ) : null}
    </div>
  );
}
