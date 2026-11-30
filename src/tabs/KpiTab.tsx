import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery } from "@tanstack/react-query";
import { loadKpis } from "../data";
import { fmtDateTime, fmtMMK } from "../supabase";
import { Notice, RefreshButton, SectionTitle } from "../ui";

const MONEY_KEYS = new Set(["revenue", "mrr", "avgprice"]);

export function KpiTab({ sb }: { sb: SupabaseClient }) {
  const kpis = useQuery({
    queryKey: ["kpis"],
    queryFn: () => loadKpis(sb),
    staleTime: 0,
  });

  if (kpis.isPending) {
    return <p className="text-sm text-[var(--dim)]">Reading live numbers from Supabase...</p>;
  }
  if (kpis.isError) {
    return (
      <Notice kind="error">
        KPI read failed:{" "}
        {kpis.error instanceof Error ? kpis.error.message : "unknown error"}.
        Nothing is shown rather than a made-up zero.
      </Notice>
    );
  }

  const data = kpis.data;
  const revenue = data.items.find((i) => i.key === "revenue");
  const mrr = data.items.find((i) => i.key === "mrr");
  const rest = data.items.filter((i) => i.key !== "revenue" && i.key !== "mrr");

  return (
    <div className="space-y-8">
      <section>
        <SectionTitle
          title="Key numbers"
          sub={`Read live at ${fmtDateTime(data.readAt)} (Yangon time). Every figure names the table it came from.`}
          right={
            <RefreshButton
              onClick={() => void kpis.refetch()}
              busy={kpis.isFetching}
              label="Refresh KPI numbers"
            />
          }
        />
        <div className="rounded-2xl bg-[var(--surface)] px-5 py-5">
          <p className="text-sm font-medium text-[var(--dim)]">
            Subscription revenue, verified payments only
          </p>
          {revenue?.error ? (
            <p className="mt-2 text-base text-red-700 dark:text-red-300">
              Could not read: {revenue.error}
            </p>
          ) : (
            <p className="font-display mt-1 text-4xl font-bold tracking-tight text-[var(--text)]">
              {fmtMMK(Number(revenue?.value ?? 0))}
            </p>
          )}
          <p className="mt-2 text-sm text-[var(--dim)]">
            Source: {revenue?.source}
            {revenue?.note ? ` · ${revenue.note}` : ""}
          </p>
          <p className="mt-1 text-sm text-[var(--dim)]">
            This is the platform's real income. Lesson payments move directly
            between students and tutors and are never counted here.
          </p>
        </div>

        <div className="mt-4 rounded-2xl bg-[var(--surface)] px-5 py-5">
          <p className="text-sm font-medium text-[var(--dim)]">MRR estimate</p>
          {mrr?.error ? (
            <p className="mt-2 text-base text-red-700 dark:text-red-300">
              Could not read: {mrr.error}
            </p>
          ) : (
            <p className="font-display mt-1 text-3xl font-bold tracking-tight text-[var(--text)]">
              {fmtMMK(Number(mrr?.value ?? 0))}
              <span className="ml-2 align-middle text-sm font-medium text-[var(--dim)]">
                per month, estimated
              </span>
            </p>
          )}
          <p className="mt-2 text-sm leading-6 text-[var(--dim)]">
            Formula: sum over live subscriptions (status active, or cancelled
            with ends_at still in the future) of the monthly equivalent plan
            price. Annual prices count at price divided by 12, free plans
            count 0, total rounded to the nearest MMK.
            {mrr?.note ? ` Currently ${mrr.note}.` : ""} Source: {mrr?.source}.
          </p>
        </div>
      </section>

      <section>
        <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {rest.map((item) => (
            <li key={item.key} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
              <p className="text-sm font-medium text-[var(--dim)]">{item.label}</p>
              {item.error ? (
                <p className="mt-1 text-sm leading-6 text-red-700 dark:text-red-300">
                  Read failed: {item.error}
                </p>
              ) : (
                <p className="font-display mt-1 text-2xl font-bold text-[var(--text)]">
                  {MONEY_KEYS.has(item.key)
                    ? fmtMMK(Number(item.value ?? 0))
                    : Number(item.value ?? 0).toLocaleString("en-US")}
                </p>
              )}
              <p className="mt-1 text-xs leading-5 text-[var(--dim)]">
                Source: {item.source}
                {item.note ? ` · ${item.note}` : ""}
              </p>
            </li>
          ))}
        </ul>
      </section>

      <section>
        <SectionTitle
          title="Bookings by status"
          sub="Source: bookings, exact count per stored status."
        />
        <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
          {data.bookingStatus.map((row) => (
            <li key={row.status} className="flex items-center justify-between py-3">
              <span className="text-base capitalize text-[var(--text)]">
                {row.status.replace(/_/g, " ")}
              </span>
              {row.error ? (
                <span className="text-sm text-red-700 dark:text-red-300">
                  Read failed
                </span>
              ) : (
                <span className="font-display text-lg font-semibold text-[var(--text)]">
                  {row.count}
                </span>
              )}
            </li>
          ))}
        </ul>
        {data.bookingStatus.some((r) => r.error) ? (
          <div className="mt-3">
            <Notice kind="error">
              One or more booking counts failed to read. The failing rows say
              so instead of showing a zero.
            </Notice>
          </div>
        ) : null}
      </section>
    </div>
  );
}
