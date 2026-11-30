import { useMemo, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../api";
import {
loadAnnouncements,
loadBookings,
loadContactMessages,
loadPayments,
loadPlans,
loadReports,
loadReviews,
loadUsers,
loadVerificationQueue,
logAudit,
rpcModerateReview,
rpcResolveReport,
rpcReviewVerification,
rpcSetSuspended,
rpcUpdatePlanPrice,
rpcVerifyPayment,
type AnnouncementRow,
type ContactRow,
type PaymentRow,
type PlanRow,
type QueueItem,
type ReportRow,
type ReviewRow,
type UserRow,
} from "../data";
import {
displayName,
fmtDate,
fmtDateTime,
fmtMMK,
getProofUrl,
type Profile,
} from "../supabase";
import {
ConfirmDialog,
EmptyState,
Field,
Notice,
SectionTitle,
StatusPill,
inputCls,
selectCls,
usePortalLog,
} from "../ui";

type Pending =
  | { kind: "verify-payment"; payment: PaymentRow; approve: boolean; note: string }
  | { kind: "review"; item: QueueItem; decision: "approve" | "reject" | "request_info"; note: string }
  | { kind: "suspend"; user: UserRow; suspended: boolean }
  | { kind: "plan-price"; plan: PlanRow; price: number }
  | { kind: "announcement-delete"; row: AnnouncementRow }
  | { kind: "announcement-toggle"; row: AnnouncementRow }
  | { kind: "message-read"; row: ContactRow }
  | { kind: "report"; row: ReportRow; status: string }
  | { kind: "review-moderate"; row: ReviewRow; status: string };

function describe(p: Pending): { title: string; body: string; confirm: string; danger: boolean } {
  switch (p.kind) {
    case "verify-payment":
      return {
        title: p.approve ? "Verify this payment?" : "Reject this payment?",
        body: `${p.payment.tutorName} · ${p.payment.planLabel} · ${fmtMMK(p.payment.amount_mmk)}${p.payment.payment_reference ? ` · ref ${p.payment.payment_reference}` : ""}. ${p.approve ? "Verifying activates the subscription and notifies the tutor." : "Rejecting requires the note you entered, so the tutor knows what to fix."}`,
        confirm: p.approve ? "Verify payment" : "Reject payment",
        danger: !p.approve,
      };
    case "review":
      return {
        title:
          p.decision === "approve"
            ? "Approve this tutor?"
            : p.decision === "reject"
              ? "Reject this tutor?"
              : "Request more information?",
        body: `${p.item.name} (${p.item.email}) is currently ${p.item.verificationStatus.replace(/_/g, " ")} with ${p.item.pendingDocuments} pending documents. The decision and your note are recorded by the site's review function.`,
        confirm:
          p.decision === "approve"
            ? "Approve tutor"
            : p.decision === "reject"
              ? "Reject tutor"
              : "Request information",
        danger: p.decision === "reject",
      };
    case "suspend":
      return {
        title: p.suspended ? "Suspend this account?" : "Reactivate this account?",
        body: `${displayName(p.user)} (${p.user.email}), role ${p.user.role.replace(/_/g, " ")}. ${p.suspended ? "A suspended account cannot use Elevate+ until reactivated." : "The account returns to normal use."}`,
        confirm: p.suspended ? "Suspend account" : "Reactivate account",
        danger: p.suspended,
      };
    case "plan-price":
      return {
        title: "Change this plan price?",
        body: `${p.plan.name} (${p.plan.slug}) goes from ${fmtMMK(p.plan.price_mmk)} to ${fmtMMK(p.price)} per ${p.plan.billing_period === "annual" ? "year" : "month"}. The new price applies on the live site and is written to the audit log by the site's own function.`,
        confirm: "Save new price",
        danger: false,
      };
    case "announcement-delete":
      return {
        title: "Delete this announcement?",
        body: `"${p.row.title}" will be removed from the site permanently.`,
        confirm: "Delete announcement",
        danger: true,
      };
    case "announcement-toggle":
      return {
        title: p.row.is_active ? "Hide this announcement?" : "Publish this announcement?",
        body: `"${p.row.title}" ${p.row.is_active ? "stops showing on the site." : "starts showing on the site for its audience."}`,
        confirm: p.row.is_active ? "Hide announcement" : "Publish announcement",
        danger: false,
      };
    case "message-read":
      return {
        title: "Mark this message as read?",
        body: `Message from ${p.row.name} (${p.row.email})${p.row.subject ? ` about "${p.row.subject}"` : ""}.`,
        confirm: "Mark as read",
        danger: false,
      };
    case "report":
      return {
        title: p.status === "resolved" ? "Resolve this report?" : "Dismiss this report?",
        body: `Report about a ${p.row.target_type}: "${p.row.reason}". The outcome and note are recorded by the site's report function.`,
        confirm: p.status === "resolved" ? "Resolve report" : "Dismiss report",
        danger: p.status === "dismissed",
      };
    case "review-moderate":
      return {
        title: p.status === "approved" ? "Approve this review?" : "Reject this review?",
        body: `Review by ${p.row.studentName} for ${p.row.tutorName}${p.row.rating ? `, rated ${p.row.rating} of 5` : ""}.`,
        confirm: p.status === "approved" ? "Approve review" : "Reject review",
        danger: p.status === "rejected",
      };
  }
}

export function ControlsTab({
  sb,
  profile,
}: {
  sb: SupabaseClient;
  profile: Profile;
}) {
  const queryClient = useQueryClient();
  const portalLog = usePortalLog();
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [proofError, setProofError] = useState<string | null>(null);

  const queue = useQuery({ queryKey: ["ctrl-queue"], queryFn: () => loadVerificationQueue(sb), staleTime: 0 });
  const payments = useQuery({ queryKey: ["ctrl-payments"], queryFn: () => loadPayments(sb), staleTime: 0 });
  const users = useQuery({ queryKey: ["ctrl-users"], queryFn: () => loadUsers(sb), staleTime: 0 });
  const plans = useQuery({ queryKey: ["ctrl-plans"], queryFn: () => loadPlans(sb), staleTime: 0 });
  const announcements = useQuery({ queryKey: ["ctrl-announcements"], queryFn: () => loadAnnouncements(sb), staleTime: 0 });
  const bookings = useQuery({ queryKey: ["ctrl-bookings"], queryFn: () => loadBookings(sb, { limit: 100 }), staleTime: 0 });
  const messages = useQuery({ queryKey: ["ctrl-messages"], queryFn: () => loadContactMessages(sb), staleTime: 0 });
  const reports = useQuery({ queryKey: ["ctrl-reports"], queryFn: () => loadReports(sb), staleTime: 0 });
  const reviews = useQuery({ queryKey: ["ctrl-reviews"], queryFn: () => loadReviews(sb), staleTime: 0 });
  const changeLog = useQuery({ queryKey: ["change-log"], queryFn: () => api.listChangeLog({ limit: 50 }) });

  const [reviewNotes, setReviewNotes] = useState<Record<string, string>>({});
  const [paymentNotes, setPaymentNotes] = useState<Record<string, string>>({});
  const [priceInputs, setPriceInputs] = useState<Record<string, string>>({});
  const [userSearch, setUserSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("all");
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annAudience, setAnnAudience] = useState("all");
  const [annError, setAnnError] = useState<string | null>(null);
  const [annBusy, setAnnBusy] = useState(false);

  const invalidate = (keys: string[]) => {
    for (const k of keys) void queryClient.invalidateQueries({ queryKey: [k] });
  };

  const openProof = async (path: string) => {
    setProofError(null);
    const res = await getProofUrl(sb, path);
    if ("error" in res) {
      setProofError(`Receipt could not be opened: ${res.error}`);
      return;
    }
    window.open(res.url, "_blank", "noopener");
  };

  const execute = async () => {
    if (!pending) return;
    setBusy(true);
    setDialogError(null);
    let outcome: { ok: boolean; message?: string } = { ok: true };
    let logAction = "";
    let logDetail = "";
    try {
      switch (pending.kind) {
        case "verify-payment": {
          const r = await rpcVerifyPayment(sb, pending.payment.id, pending.approve, pending.note);
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = pending.approve ? "Payment verified" : "Payment rejected";
          logDetail = `${pending.payment.tutorName} · ${fmtMMK(pending.payment.amount_mmk)} · ${pending.payment.planLabel}`;
          if (r.ok) invalidate(["ctrl-payments", "income", "kpis", "supabase-health"]);
          break;
        }
        case "review": {
          const r = await rpcReviewVerification(sb, pending.item.tutorId, pending.decision, pending.note);
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = `Verification ${pending.decision}`;
          logDetail = `${pending.item.name} (${pending.item.email})`;
          if (r.ok) invalidate(["ctrl-queue", "kpis"]);
          break;
        }
        case "suspend": {
          const r = await rpcSetSuspended(sb, pending.user.id, pending.suspended, "");
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = pending.suspended ? "Account suspended" : "Account reactivated";
          logDetail = `${displayName(pending.user)} (${pending.user.email})`;
          if (r.ok) invalidate(["ctrl-users", "kpis"]);
          break;
        }
        case "plan-price": {
          const r = await rpcUpdatePlanPrice(sb, pending.plan.id, pending.price);
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = "Plan price changed";
          logDetail = `${pending.plan.name} (${pending.plan.slug}): ${fmtMMK(pending.plan.price_mmk)} to ${fmtMMK(pending.price)}`;
          if (r.ok) invalidate(["ctrl-plans", "kpis"]);
          break;
        }
        case "announcement-delete": {
          const { error } = await sb.from("announcements").delete().eq("id", pending.row.id);
          outcome = error ? { ok: false, message: error.message } : { ok: true };
          logAction = "Announcement deleted";
          logDetail = pending.row.title;
          if (!error) {
            await logAudit(sb, profile.id, "announcement_deleted", "announcement", pending.row.id, { title: pending.row.title });
            invalidate(["ctrl-announcements"]);
          }
          break;
        }
        case "announcement-toggle": {
          const { error } = await sb
            .from("announcements")
            .update({ is_active: !pending.row.is_active })
            .eq("id", pending.row.id);
          outcome = error ? { ok: false, message: error.message } : { ok: true };
          logAction = pending.row.is_active ? "Announcement hidden" : "Announcement published";
          logDetail = pending.row.title;
          if (!error) {
            await logAudit(sb, profile.id, logAction.toLowerCase().replace(/ /g, "_"), "announcement", pending.row.id, { title: pending.row.title });
            invalidate(["ctrl-announcements"]);
          }
          break;
        }
        case "message-read": {
          const { error } = await sb
            .from("contact_messages")
            .update({ read_at: new Date().toISOString() })
            .eq("id", pending.row.id);
          outcome = error ? { ok: false, message: error.message } : { ok: true };
          logAction = "Contact message marked read";
          logDetail = `${pending.row.name} (${pending.row.email})`;
          if (!error) {
            await logAudit(sb, profile.id, "contact_message_read", "contact_message", pending.row.id, {});
            invalidate(["ctrl-messages", "kpis"]);
          }
          break;
        }
        case "report": {
          const r = await rpcResolveReport(sb, pending.row.id, pending.status, "Handled from the Elevate+ admin portal.");
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = pending.status === "resolved" ? "Report resolved" : "Report dismissed";
          logDetail = `${pending.row.target_type}: ${pending.row.reason}`;
          if (r.ok) invalidate(["ctrl-reports"]);
          break;
        }
        case "review-moderate": {
          const r = await rpcModerateReview(sb, pending.row.id, pending.status);
          outcome = r.ok ? { ok: true } : { ok: false, message: r.message };
          logAction = pending.status === "approved" ? "Review approved" : "Review rejected";
          logDetail = `${pending.row.studentName} for ${pending.row.tutorName}`;
          if (r.ok) invalidate(["ctrl-reviews"]);
          break;
        }
      }
    } catch (err) {
      outcome = { ok: false, message: err instanceof Error ? err.message : String(err) };
    }
    setBusy(false);
    if (!outcome.ok) {
      setDialogError(outcome.message ?? "The action failed.");
      return;
    }
    portalLog(logAction, logDetail);
    setSuccess(`${logAction}: ${logDetail}`);
    setPending(null);
  };

  const submitAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    setAnnError(null);
    if (!annTitle.trim()) return setAnnError("Give the announcement a title.");
    if (!annBody.trim()) return setAnnError("Write the announcement text.");
    setAnnBusy(true);
    const { data, error } = await sb
      .from("announcements")
      .insert({
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
        is_active: true,
        published_by: profile.id,
      })
      .select("id")
      .single();
    setAnnBusy(false);
    if (error) {
      setAnnError(`Announcement was not saved: ${error.message}`);
      return;
    }
    await logAudit(sb, profile.id, "announcement_created", "announcement", (data as { id: string }).id, { title: annTitle.trim(), audience: annAudience });
    portalLog("Announcement published", annTitle.trim());
    setSuccess(`Announcement published: ${annTitle.trim()}`);
    setAnnTitle("");
    setAnnBody("");
    invalidate(["ctrl-announcements"]);
  };

  const filteredUsers = useMemo(() => {
    const rows = users.data?.users ?? [];
    return rows.filter((u) => {
      if (roleFilter !== "all" && u.role !== roleFilter) return false;
      const q = userSearch.trim().toLowerCase();
      if (!q) return true;
      return `${displayName(u)} ${u.email}`.toLowerCase().includes(q);
    });
  }, [users.data, userSearch, roleFilter]);

  const pendingPayments = (payments.data?.payments ?? []).filter(
    (p) => p.status === "pending_verification",
  );
  const otherPayments = (payments.data?.payments ?? []).filter(
    (p) => p.status !== "pending_verification",
  );
  const openReports = (reports.data?.rows ?? []).filter((r) => r.status === "open" || r.status === "under_review");
  const actionableReviews = (reviews.data?.rows ?? []).filter(
    (r) => r.status === "pending" || r.status === "reported",
  );

  const dlg = pending ? describe(pending) : null;

  return (
    <div className="space-y-10">
      {success ? <Notice kind="success">{success}</Notice> : null}
      {proofError ? <Notice kind="error">{proofError}</Notice> : null}

      <section>
        <SectionTitle title="Verification queue" sub="Decisions run through the site's review_verification function, which sets the status, notifies the tutor, and writes the audit log." />
        {queue.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading the queue...</p>
        ) : queue.data?.error ? (
          <Notice kind="error">Queue could not be read: {queue.data.error}</Notice>
        ) : queue.data && queue.data.queue.length === 0 ? (
          <EmptyState>Nobody is waiting for a verification decision.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {(queue.data?.queue ?? []).map((item) => (
              <li key={item.tutorId} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[var(--text)]">{item.name}</p>
                    <p className="text-sm text-[var(--dim)]">{item.email}</p>
                  </div>
                  <StatusPill status={item.verificationStatus} />
                </div>
                <p className="mt-2 text-sm text-[var(--dim)]">
                  {item.pendingDocuments} pending documents · {item.documents.length} submitted · profile {item.isPublished ? "published" : "not published"}
                </p>
                {item.documents.length > 0 ? (
                  <ul className="mt-1 text-sm text-[var(--dim)]">
                    {item.documents.map((d) => (
                      <li key={d.id}>
                        {d.document_type.replace(/_/g, " ")} · {d.status} · {fmtDate(d.created_at)}
                      </li>
                    ))}
                  </ul>
                ) : null}
                <label className="mt-3 block">
                  <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                    Note for the tutor (required to reject or request info)
                  </span>
                  <input
                    aria-label={`Review note for ${item.name}`}
                    className={inputCls}
                    value={reviewNotes[item.tutorId] ?? ""}
                    onChange={(e) =>
                      setReviewNotes((s) => ({ ...s, [item.tutorId]: e.target.value }))
                    }
                    placeholder="What you checked, or what is missing"
                  />
                </label>
                <div className="mt-3 flex flex-wrap gap-2">
                  <button type="button" aria-label={`Approve ${item.name}`} onClick={() => { setDialogError(null); setPending({ kind: "review", item, decision: "approve", note: reviewNotes[item.tutorId] ?? "" }); }} className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white">
                    Approve
                  </button>
                  <button type="button" aria-label={`Request more information from ${item.name}`} onClick={() => { setDialogError(null); setPending({ kind: "review", item, decision: "request_info", note: reviewNotes[item.tutorId] ?? "" }); }} className="min-h-10 rounded-full border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)]">
                    Request info
                  </button>
                  <button type="button" aria-label={`Reject ${item.name}`} onClick={() => { setDialogError(null); setPending({ kind: "review", item, decision: "reject", note: reviewNotes[item.tutorId] ?? "" }); }} className="min-h-10 rounded-full border border-[#C0392B] px-4 text-sm font-medium text-[#C0392B]">
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Subscription payments" sub="Verification runs through verify_subscription_payment, which activates the subscription on approval. Receipts open through a private 60 second signed link, never a public URL." />
        {payments.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading payments...</p>
        ) : payments.data?.error ? (
          <Notice kind="error">Payments could not be read: {payments.data.error}</Notice>
        ) : (
          <>
            {pendingPayments.length === 0 ? (
              <EmptyState>No payments are waiting for verification.</EmptyState>
            ) : (
              <ul className="space-y-3">
                {pendingPayments.map((p) => (
                  <li key={p.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <p className="text-base font-semibold text-[var(--text)]">{p.tutorName}</p>
                        <p className="text-sm text-[var(--dim)]">
                          {p.planLabel} · {fmtDate(p.created_at)} · {p.payment_method ?? "method not recorded"}
                          {p.payment_reference ? ` · ref ${p.payment_reference}` : " · no reference"}
                        </p>
                      </div>
                      <p className="font-display text-base font-bold text-[var(--text)]">{fmtMMK(p.amount_mmk)}</p>
                    </div>
                    {p.proof_storage_path ? (
                      <button type="button" aria-label={`View receipt for payment by ${p.tutorName}`} onClick={() => void openProof(p.proof_storage_path as string)} className="mt-2 min-h-9 rounded-full border border-[var(--border)] px-3 text-sm font-medium text-[var(--accent-strong)]">
                        View receipt (60 second link)
                      </button>
                    ) : (
                      <p className="mt-1 text-sm text-[var(--dim)]">No receipt attached to this payment.</p>
                    )}
                    <label className="mt-3 block">
                      <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">
                        Admin note (required to reject)
                      </span>
                      <input
                        aria-label={`Verification note for payment by ${p.tutorName}`}
                        className={inputCls}
                        value={paymentNotes[p.id] ?? ""}
                        onChange={(e) => setPaymentNotes((s) => ({ ...s, [p.id]: e.target.value }))}
                        placeholder="Checked against the KBZPay transfer, or what is wrong"
                      />
                    </label>
                    <div className="mt-3 flex gap-2">
                      <button type="button" aria-label={`Verify payment by ${p.tutorName}`} onClick={() => { setDialogError(null); setPending({ kind: "verify-payment", payment: p, approve: true, note: paymentNotes[p.id] ?? "" }); }} className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white">
                        Verify
                      </button>
                      <button type="button" aria-label={`Reject payment by ${p.tutorName}`} onClick={() => { setDialogError(null); setPending({ kind: "verify-payment", payment: p, approve: false, note: paymentNotes[p.id] ?? "" }); }} className="min-h-10 rounded-full border border-[#C0392B] px-4 text-sm font-medium text-[#C0392B]">
                        Reject
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            {otherPayments.length > 0 ? (
              <>
                <h3 className="font-display mb-2 mt-6 text-base font-semibold text-[var(--text)]">Already decided</h3>
                <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
                  {otherPayments.slice(0, 20).map((p) => (
                    <li key={p.id} className="flex items-start justify-between gap-3 py-3">
                      <div>
                        <p className="text-base text-[var(--text)]">{p.tutorName}</p>
                        <p className="text-sm text-[var(--dim)]">
                          {p.planLabel} · {fmtDate(p.created_at)}
                          {p.admin_note ? ` · note: ${p.admin_note}` : ""}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-display text-base font-bold text-[var(--text)]">{fmtMMK(p.amount_mmk)}</p>
                        <StatusPill status={p.status} />
                      </div>
                    </li>
                  ))}
                </ul>
              </>
            ) : null}
          </>
        )}
      </section>

      <section>
        <SectionTitle title="Users" sub="Suspension runs through set_user_suspended. Roles themselves are set by the site's own onboarding and cannot be rewritten from here." />
        <div className="mb-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Search users</span>
            <input aria-label="Search users by name or email" className={inputCls} value={userSearch} onChange={(e) => setUserSearch(e.target.value)} placeholder="Name or email" />
          </label>
          <label className="block">
            <span className="mb-1.5 block text-sm font-medium text-[var(--text)]">Role</span>
            <select aria-label="Filter users by role" className={selectCls} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
              <option value="all">All roles</option>
              <option value="student">Students</option>
              <option value="guardian">Guardians</option>
              <option value="tutor">Tutors</option>
              <option value="moderator">Moderators</option>
              <option value="verification_officer">Verification officers</option>
              <option value="support_agent">Support agents</option>
              <option value="super_admin">Super admins</option>
            </select>
          </label>
        </div>
        {users.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading users...</p>
        ) : users.data?.error ? (
          <Notice kind="error">Users could not be read: {users.data.error}</Notice>
        ) : filteredUsers.length === 0 ? (
          <EmptyState>No users match. The full list holds up to the 200 newest accounts.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {filteredUsers.map((u) => (
              <li key={u.id} className="flex items-center gap-3 py-3.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium text-[var(--text)]">{displayName(u)}</p>
                  <p className="truncate text-sm text-[var(--dim)]">
                    {u.email} · {u.role.replace(/_/g, " ")} · joined {fmtDate(u.created_at)}
                    {u.is_suspended ? " · suspended" : ""}
                  </p>
                </div>
                {u.id !== profile.id ? (
                  <button
                    type="button"
                    aria-label={`${u.is_suspended ? "Reactivate" : "Suspend"} ${displayName(u)}`}
                    onClick={() => { setDialogError(null); setPending({ kind: "suspend", user: u, suspended: !u.is_suspended }); }}
                    className={`min-h-10 shrink-0 rounded-full px-4 text-sm font-medium ${u.is_suspended ? "bg-[var(--accent)] text-white" : "border border-[#C0392B] text-[#C0392B]"}`}
                  >
                    {u.is_suspended ? "Reactivate" : "Suspend"}
                  </button>
                ) : (
                  <span className="shrink-0 text-sm text-[var(--dim)]">You</span>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Plan prices" sub="Price changes run through update_subscription_plan_price, which only a super_admin session can call. The site's own function writes the audit entry." />
        {plans.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading plans...</p>
        ) : plans.data && "error" in plans.data ? (
          <Notice kind="error">Plans could not be read: {plans.data.error}</Notice>
        ) : (
          <ul className="space-y-3">
            {((plans.data && "plans" in plans.data ? plans.data.plans : []) as PlanRow[]).map((plan) => (
              <li key={plan.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[var(--text)]">{plan.name} ({plan.slug})</p>
                    <p className="text-sm text-[var(--dim)]">
                      {plan.billing_period} · {plan.is_active ? "active" : "inactive"} · current price {fmtMMK(plan.price_mmk)}
                    </p>
                  </div>
                </div>
                <div className="mt-3 flex gap-2">
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    aria-label={`New price in MMK for ${plan.name} ${plan.slug}`}
                    className={inputCls}
                    value={priceInputs[plan.id] ?? String(plan.price_mmk)}
                    onChange={(e) => setPriceInputs((s) => ({ ...s, [plan.id]: e.target.value }))}
                  />
                  <button
                    type="button"
                    aria-label={`Save new price for ${plan.name} ${plan.slug}`}
                    onClick={() => {
                      const price = Number(priceInputs[plan.id] ?? plan.price_mmk);
                      if (!Number.isFinite(price) || price < 0) {
                        setSuccess(null);
                        setProofError("Enter a price of 0 MMK or more before saving.");
                        return;
                      }
                      setDialogError(null);
                      setPending({ kind: "plan-price", plan, price: Math.round(price) });
                    }}
                    className="min-h-11 shrink-0 rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white"
                  >
                    Save price
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Announcements" sub="Stored in the announcements table under the site's privileged Row Level Security policies, so they appear on Elevate+ exactly as written here." />
        <form onSubmit={submitAnnouncement} className="space-y-3 rounded-2xl bg-[var(--surface)] px-5 py-5">
          <Field label="Title">
            <input aria-label="Announcement title" className={inputCls} value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} maxLength={160} placeholder="Announcement title" />
          </Field>
          <Field label="Text">
            <textarea aria-label="Announcement text" className={`${inputCls} min-h-24 py-2`} value={annBody} onChange={(e) => setAnnBody(e.target.value)} maxLength={2000} placeholder="What should people know" />
          </Field>
          <Field label="Audience">
            <select aria-label="Announcement audience" className={selectCls} value={annAudience} onChange={(e) => setAnnAudience(e.target.value)}>
              <option value="all">Everyone</option>
              <option value="students">Students</option>
              <option value="tutors">Tutors</option>
              <option value="guardians">Guardians</option>
            </select>
          </Field>
          {annError ? <Notice kind="error">{annError}</Notice> : null}
          <button type="submit" disabled={annBusy} className="min-h-11 w-full rounded-xl bg-[var(--accent)] px-4 text-sm font-semibold text-white">
            {annBusy ? "Publishing..." : "Publish announcement"}
          </button>
        </form>
        {announcements.isPending ? (
          <p className="mt-3 text-sm text-[var(--dim)]">Reading announcements...</p>
        ) : announcements.data?.error ? (
          <div className="mt-3"><Notice kind="error">Announcements could not be read: {announcements.data.error}</Notice></div>
        ) : (announcements.data?.rows ?? []).length === 0 ? (
          <div className="mt-3"><EmptyState>No announcements yet.</EmptyState></div>
        ) : (
          <ul className="mt-3 space-y-3">
            {(announcements.data?.rows ?? []).map((row) => (
              <li key={row.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[var(--text)]">{row.title}</p>
                    <p className="text-sm text-[var(--dim)]">{fmtDate(row.created_at)} · audience {row.audience} · {row.is_active ? "live" : "hidden"}</p>
                  </div>
                  <StatusPill status={row.is_active ? "published" : "suspended"} />
                </div>
                <p className="mt-2 text-sm leading-6 text-[var(--dim)]">{row.body}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" aria-label={`${row.is_active ? "Hide" : "Publish"} announcement ${row.title}`} onClick={() => { setDialogError(null); setPending({ kind: "announcement-toggle", row }); }} className="min-h-10 rounded-full border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)]">
                    {row.is_active ? "Hide" : "Publish"}
                  </button>
                  <button type="button" aria-label={`Delete announcement ${row.title}`} onClick={() => { setDialogError(null); setPending({ kind: "announcement-delete", row }); }} className="min-h-10 rounded-full border border-[#C0392B] px-4 text-sm font-medium text-[#C0392B]">
                    Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Bookings" sub="The 100 newest bookings, read live. Booking status changes run through the site's booking functions with the student and tutor involved, and no admin booking function exists in the verified admin surface, so this list is view-only rather than pretending to control bookings it cannot safely change." />
        {bookings.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading bookings...</p>
        ) : bookings.data?.error ? (
          <Notice kind="error">Bookings could not be read: {bookings.data.error}</Notice>
        ) : (bookings.data?.bookings ?? []).length === 0 ? (
          <EmptyState>No bookings yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {(bookings.data?.bookings ?? []).map((b) => (
              <li key={b.id} className="flex items-start justify-between gap-3 py-3.5">
                <div>
                  <p className="text-base font-medium text-[var(--text)]">{b.studentName} → {b.tutorName}</p>
                  <p className="text-sm text-[var(--dim)]">
                    Lesson {fmtDateTime(b.starts_at)} · payment {b.payment_status.replace(/_/g, " ")}
                  </p>
                </div>
                <div className="text-right">
                  <p className="font-display text-base font-bold text-[var(--text)]">{fmtMMK(b.price_mmk)}</p>
                  <StatusPill status={b.status} />
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Contact messages" sub="From the site's contact form, stored in contact_messages." />
        {messages.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading messages...</p>
        ) : messages.data?.error ? (
          <Notice kind="error">Messages could not be read: {messages.data.error}</Notice>
        ) : (messages.data?.rows ?? []).length === 0 ? (
          <EmptyState>No contact messages yet.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {(messages.data?.rows ?? []).map((row) => (
              <li key={row.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-base font-semibold text-[var(--text)]">{row.name}</p>
                    <p className="text-sm text-[var(--dim)]">{row.email} · {fmtDateTime(row.created_at)}</p>
                  </div>
                  <StatusPill status={row.read_at ? "read" : "pending"} />
                </div>
                {row.subject ? <p className="mt-2 text-base font-medium text-[var(--text)]">{row.subject}</p> : null}
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-[var(--dim)]">{row.message}</p>
                {!row.read_at ? (
                  <button type="button" aria-label={`Mark message from ${row.name} as read`} onClick={() => { setDialogError(null); setPending({ kind: "message-read", row }); }} className="mt-3 min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white">
                    Mark as read
                  </button>
                ) : (
                  <p className="mt-2 text-sm text-[var(--dim)]">Read at {fmtDateTime(row.read_at)}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Reports" sub="Open reports, handled through resolve_report." />
        {reports.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading reports...</p>
        ) : reports.data?.error ? (
          <Notice kind="error">Reports could not be read: {reports.data.error}</Notice>
        ) : openReports.length === 0 ? (
          <EmptyState>No open reports.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {openReports.map((row) => (
              <li key={row.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <p className="text-base font-semibold text-[var(--text)]">{row.reason}</p>
                <p className="text-sm text-[var(--dim)]">
                  Target: {row.target_type} · reported {fmtDate(row.created_at)} · status {row.status.replace(/_/g, " ")}
                </p>
                {row.details ? <p className="mt-1 text-sm leading-6 text-[var(--dim)]">{row.details}</p> : null}
                <div className="mt-3 flex gap-2">
                  <button type="button" aria-label={`Resolve report ${row.reason}`} onClick={() => { setDialogError(null); setPending({ kind: "report", row, status: "resolved" }); }} className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white">
                    Resolve
                  </button>
                  <button type="button" aria-label={`Dismiss report ${row.reason}`} onClick={() => { setDialogError(null); setPending({ kind: "report", row, status: "dismissed" }); }} className="min-h-10 rounded-full border border-[var(--border)] px-4 text-sm font-medium text-[var(--text)]">
                    Dismiss
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Review moderation" sub="Reviews waiting for a decision, handled through moderate_review." />
        {reviews.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading reviews...</p>
        ) : reviews.data?.error ? (
          <Notice kind="error">Reviews could not be read: {reviews.data.error}</Notice>
        ) : actionableReviews.length === 0 ? (
          <EmptyState>No reviews are waiting for moderation.</EmptyState>
        ) : (
          <ul className="space-y-3">
            {actionableReviews.map((row) => (
              <li key={row.id} className="rounded-2xl bg-[var(--surface)] px-5 py-4">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-base font-semibold text-[var(--text)]">
                    {row.studentName} → {row.tutorName}
                  </p>
                  <StatusPill status={row.status} />
                </div>
                <p className="text-sm text-[var(--dim)]">
                  {row.rating ? `Rated ${row.rating} of 5 · ` : ""}{fmtDate(row.created_at)}
                </p>
                {row.body ? <p className="mt-1 text-sm leading-6 text-[var(--dim)]">{row.body}</p> : null}
                <div className="mt-3 flex gap-2">
                  <button type="button" aria-label={`Approve review by ${row.studentName}`} onClick={() => { setDialogError(null); setPending({ kind: "review-moderate", row, status: "approved" }); }} className="min-h-10 rounded-full bg-[var(--accent)] px-4 text-sm font-semibold text-white">
                    Approve
                  </button>
                  <button type="button" aria-label={`Reject review by ${row.studentName}`} onClick={() => { setDialogError(null); setPending({ kind: "review-moderate", row, status: "rejected" }); }} className="min-h-10 rounded-full border border-[#C0392B] px-4 text-sm font-medium text-[#C0392B]">
                    Reject
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section>
        <SectionTitle title="Change log" sub="Every confirmed action in this portal is recorded here on this device only, and the site's own functions also write to the Supabase audit log." />
        {changeLog.isPending ? (
          <p className="text-sm text-[var(--dim)]">Reading the log...</p>
        ) : (changeLog.data?.entries ?? []).length === 0 ? (
          <EmptyState>No changes made from this portal yet.</EmptyState>
        ) : (
          <ul className="divide-y divide-[var(--border)] rounded-2xl bg-[var(--surface)] px-4">
            {(changeLog.data?.entries ?? []).map((entry) => (
              <li key={entry.id} className="py-3">
                <p className="text-base font-medium text-[var(--text)]">{entry.action}</p>
                <p className="text-sm text-[var(--dim)]">
                  {entry.detail} · {fmtDateTime(entry.created_at)}
                </p>
              </li>
            ))}
          </ul>
        )}
      </section>

      {pending && dlg ? (
        <ConfirmDialog
          title={dlg.title}
          body={dlg.body}
          confirmLabel={dlg.confirm}
          danger={dlg.danger}
          busy={busy}
          error={dialogError}
          onConfirm={() => void execute()}
          onCancel={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}
