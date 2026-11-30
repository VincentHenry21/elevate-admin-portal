import { useCallback, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";

export function usePortalLog() {
  const queryClient = useQueryClient();
  const mutation = useMutation({
    mutationFn: async (entry: { action: string; detail: string }) =>
      await api.logChange(entry),
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: ["change-log"] }),
    onError: () => {
      // Logging must never mask the result of the admin action itself.
    },
  });
  return useCallback(
    (action: string, detail: string) => mutation.mutate({ action, detail }),
    [mutation],
  );
}

export function ConfirmDialog({
  title,
  body,
  confirmLabel,
  danger,
  busy,
  error,
  onConfirm,
  onCancel,
}: {
  title: string;
  body: string;
  confirmLabel: string;
  danger?: boolean;
  busy: boolean;
  error: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 p-4 sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div className="w-full max-w-md rounded-2xl bg-[var(--surface)] p-5 shadow-xl">
        <h3 className="text-lg font-semibold text-[var(--text)]">{title}</h3>
        <p className="mt-2 text-sm leading-6 text-[var(--dim)]">{body}</p>
        {error ? (
          <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800 dark:bg-red-950 dark:text-red-200">
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex gap-3">
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="min-h-11 flex-1 rounded-xl border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)]"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={busy}
            className={`min-h-11 flex-1 rounded-xl px-4 text-sm font-semibold text-white ${
              danger ? "bg-[#C0392B]" : "bg-[var(--accent)]"
            }`}
          >
            {busy ? "Working..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export function Notice({
  kind,
  children,
}: {
  kind: "error" | "success" | "info";
  children: ReactNode;
}) {
  const styles =
    kind === "error"
      ? "bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200"
      : kind === "success"
        ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
        : "bg-[var(--surface-alt)] text-[var(--dim)]";
  return (
    <p className={`rounded-xl px-4 py-3 text-sm leading-6 ${styles}`} role="status">
      {children}
    </p>
  );
}

export function SectionTitle({
  title,
  sub,
  right,
}: {
  title: string;
  sub?: string;
  right?: ReactNode;
}) {
  return (
    <div className="mb-3 flex items-start justify-between gap-3">
      <div>
        <h2 className="font-display text-xl font-semibold text-[var(--text)]">
          {title}
        </h2>
        {sub ? <p className="mt-1 text-sm text-[var(--dim)]">{sub}</p> : null}
      </div>
      {right}
    </div>
  );
}

export function RefreshButton({
  onClick,
  busy,
  label,
}: {
  onClick: () => void;
  busy: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={busy}
      aria-label={label}
      className="min-h-10 shrink-0 rounded-full border border-[var(--border)] bg-[var(--surface)] px-4 text-sm font-medium text-[var(--accent-strong)]"
    >
      {busy ? "Reading..." : "Refresh"}
    </button>
  );
}

export function StatusPill({ status }: { status: string }) {
  const good = ["verified", "active", "completed", "confirmed", "accepted", "approved", "published"].includes(status);
  const bad = ["rejected", "cancelled", "expired", "suspended", "declined", "no_show"].includes(status);
  const cls = good
    ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-900 dark:text-emerald-100"
    : bad
      ? "bg-red-100 text-red-900 dark:bg-red-900 dark:text-red-100"
      : "bg-amber-100 text-amber-900 dark:bg-amber-900 dark:text-amber-100";
  return (
    <span className={`inline-block rounded-full px-2.5 py-1 text-xs font-semibold ${cls}`}>
      {status.replace(/_/g, " ")}
    </span>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-5 py-8 text-center text-sm leading-6 text-[var(--dim)]">
      {children}
    </div>
  );
}

export function Field({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <label className="block">
      <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
        {label}
      </span>
      {children}
    </label>
  );
}

export const inputCls =
  "min-h-11 w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 text-base text-[var(--text)]";
export const selectCls = inputCls;
