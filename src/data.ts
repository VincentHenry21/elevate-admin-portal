import type { SupabaseClient } from "@supabase/supabase-js";
import { displayName } from "./supabase";

type CountOutcome = { count: number } | { error: string };

async function exactCount(
  query: PromiseLike<{ count: number | null; error: { message: string } | null }>,
): Promise<CountOutcome> {
  const { count, error } = await query;
  if (error) return { error: error.message };
  return { count: count ?? 0 };
}

function countOf(sb: SupabaseClient, table: string) {
  return sb.from(table).select("id", { count: "exact", head: true });
}

/* ------------------------------- KPIs ---------------------------------- */

export type KpiItem = {
  key: string;
  label: string;
  value: string | null;
  error: string | null;
  source: string;
  note?: string;
};

export type KpiResult = {
  readAt: string;
  items: KpiItem[];
  bookingStatus: Array<{ status: string; count: number | null; error: string | null }>;
};

const BOOKING_STATUSES = [
  "pending",
  "accepted",
  "confirmed",
  "completed",
  "cancelled",
  "declined",
  "reschedule_requested",
  "no_show",
  "expired",
];

export async function loadKpis(sb: SupabaseClient): Promise<KpiResult> {
  const nowIso = new Date().toISOString();
  const [
    usersTotal,
    students,
    guardians,
    tutors,
    published,
    queue,
    paymentsTotal,
    unread,
    bookingsTotal,
    ...statusCounts
  ] = await Promise.all([
    exactCount(countOf(sb, "profiles")),
    exactCount(countOf(sb, "profiles").eq("role", "student")),
    exactCount(countOf(sb, "profiles").eq("role", "guardian")),
    exactCount(countOf(sb, "profiles").eq("role", "tutor")),
    exactCount(
      sb
        .from("tutor_profiles")
        .select("profile_id", { count: "exact", head: true })
        .eq("is_published", true),
    ),
    exactCount(
      sb
        .from("tutor_profiles")
        .select("profile_id", { count: "exact", head: true })
        .in("verification_status", ["under_review", "additional_info_required"]),
    ),
    exactCount(countOf(sb, "subscription_payments")),
    exactCount(
      sb
        .from("contact_messages")
        .select("id", { count: "exact", head: true })
        .is("read_at", null),
    ),
    exactCount(countOf(sb, "bookings")),
    ...BOOKING_STATUSES.map((s) =>
      exactCount(countOf(sb, "bookings").eq("status", s)),
    ),
  ]);

  const [verifiedRes, liveSubsRes, plansRes, pricesRes] = await Promise.all([
    sb
      .from("subscription_payments")
      .select("amount_mmk")
      .eq("status", "verified")
      .limit(5000),
    sb
      .from("subscriptions")
      .select("plan_id, status, ends_at")
      .in("status", ["active", "cancelled"])
      .gt("ends_at", nowIso)
      .limit(5000),
    sb.from("subscription_plans").select("id, slug, price_mmk, billing_period"),
    sb.from("bookings").select("price_mmk").limit(5000),
  ]);

  const item = (
    key: string,
    label: string,
    outcome: CountOutcome,
    source: string,
  ): KpiItem => ({
    key,
    label,
    value: "error" in outcome ? null : String(outcome.count),
    error: "error" in outcome ? outcome.error : null,
    source,
  });

  const items: KpiItem[] = [
    item("users", "Total users", usersTotal, "profiles · exact count"),
    item("students", "Students", students, "profiles where role = student"),
    item("guardians", "Guardians", guardians, "profiles where role = guardian"),
    item("tutors", "Tutors", tutors, "profiles where role = tutor"),
    item(
      "published",
      "Published tutors",
      published,
      "tutor_profiles where is_published = true",
    ),
    item("bookings", "Total bookings", bookingsTotal, "bookings · exact count"),
    item(
      "payments",
      "Subscription payments (all statuses)",
      paymentsTotal,
      "subscription_payments · exact count",
    ),
    item(
      "queue",
      "Verification queue",
      queue,
      "tutor_profiles under review or needing more info",
    ),
    item(
      "unread",
      "Unread contact messages",
      unread,
      "contact_messages where read_at is empty",
    ),
  ];

  if (verifiedRes.error) {
    items.push({
      key: "revenue",
      label: "Subscription revenue (verified)",
      value: null,
      error: verifiedRes.error.message,
      source: "subscription_payments where status = verified",
    });
  } else {
    const rows = (verifiedRes.data ?? []) as Array<{ amount_mmk: number }>;
    const sum = rows.reduce((a, r) => a + (r.amount_mmk ?? 0), 0);
    items.push({
      key: "revenue",
      label: "Subscription revenue (verified)",
      value: String(sum),
      error: null,
      source: "subscription_payments where status = verified · sum of amount_mmk",
      note: `${rows.length} verified payments`,
    });
  }

  if (liveSubsRes.error || plansRes.error) {
    items.push({
      key: "mrr",
      label: "MRR estimate",
      value: null,
      error: (liveSubsRes.error ?? plansRes.error)?.message ?? "Unknown error",
      source: "subscriptions (live) joined to subscription_plans",
    });
  } else {
    const plans = new Map(
      ((plansRes.data ?? []) as Array<{
        id: string;
        slug: string;
        price_mmk: number;
        billing_period: string;
      }>).map((p) => [p.id, p]),
    );
    let total = 0;
    let livePaid = 0;
    for (const sub of (liveSubsRes.data ?? []) as Array<{ plan_id: string }>) {
      const plan = plans.get(sub.plan_id);
      if (!plan || plan.slug.startsWith("free") || plan.price_mmk === 0) continue;
      livePaid += 1;
      total += plan.billing_period === "annual" ? plan.price_mmk / 12 : plan.price_mmk;
    }
    items.push({
      key: "mrr",
      label: "MRR estimate",
      value: String(Math.round(total)),
      error: null,
      source: "subscriptions (live) joined to subscription_plans",
      note: `${livePaid} live paid subscriptions`,
    });
  }

  if (pricesRes.error) {
    items.push({
      key: "avgprice",
      label: "Average booking price",
      value: null,
      error: pricesRes.error.message,
      source: "bookings · average of price_mmk",
    });
  } else {
    const rows = (pricesRes.data ?? []) as Array<{ price_mmk: number }>;
    const avg =
      rows.length > 0
        ? rows.reduce((a, r) => a + (r.price_mmk ?? 0), 0) / rows.length
        : 0;
    items.push({
      key: "avgprice",
      label: "Average booking price",
      value: String(Math.round(avg)),
      error: null,
      source: "bookings · average of price_mmk",
      note: `Across ${rows.length} bookings. Lesson money moves directly between student and tutor, never through the platform.`,
    });
  }

  return {
    readAt: new Date().toISOString(),
    items,
    bookingStatus: BOOKING_STATUSES.map((status, i) => {
      const outcome = statusCounts[i];
      return {
        status,
        count: outcome && !("error" in outcome) ? outcome.count : null,
        error: outcome && "error" in outcome ? outcome.error : null,
      };
    }),
  };
}

/* --------------------------- shared lookups ----------------------------- */

export type PlanRow = {
  id: string;
  slug: string;
  name: string;
  price_mmk: number;
  billing_period: string;
  is_active: boolean;
  sort_order: number;
};

export async function loadPlans(
  sb: SupabaseClient,
): Promise<{ plans: PlanRow[] } | { error: string }> {
  const { data, error } = await sb
    .from("subscription_plans")
    .select("id, slug, name, price_mmk, billing_period, is_active, sort_order")
    .order("sort_order");
  if (error) return { error: error.message };
  return { plans: (data ?? []) as PlanRow[] };
}

async function nameMap(
  sb: SupabaseClient,
  ids: string[],
): Promise<Map<string, string>> {
  const map = new Map<string, string>();
  const unique = [...new Set(ids.filter(Boolean))];
  if (unique.length === 0) return map;
  const { data } = await sb
    .from("profiles")
    .select("id, email, full_name, display_name")
    .in("id", unique);
  for (const row of (data ?? []) as Array<{
    id: string;
    email: string;
    full_name: string | null;
    display_name: string | null;
  }>) {
    map.set(row.id, displayName(row));
  }
  return map;
}

/* ------------------------------ Income ---------------------------------- */

export type PaymentRow = {
  id: string;
  subscription_id: string;
  amount_mmk: number;
  payment_reference: string | null;
  payment_method: string | null;
  status: string;
  verified_at: string | null;
  admin_note: string | null;
  proof_storage_path: string | null;
  created_at: string;
  tutorId: string | null;
  tutorName: string;
  planLabel: string;
};

export type BookingRowLite = {
  id: string;
  tutor_id: string | null;
  student_id: string | null;
  tutorName: string;
  studentName: string;
  status: string;
  payment_status: string;
  payment_reference: string | null;
  price_mmk: number;
  starts_at: string;
  created_at: string;
  cancel_reason: string | null;
};

export type IncomeData = {
  readAt: string;
  payments: PaymentRow[];
  paymentsError: string | null;
  bookings: BookingRowLite[];
  bookingsError: string | null;
};

export async function loadPayments(sb: SupabaseClient): Promise<{
  payments: PaymentRow[];
  error: string | null;
}> {
  const { data, error } = await sb
    .from("subscription_payments")
    .select(
      "id, subscription_id, amount_mmk, payment_reference, payment_method, status, verified_at, admin_note, proof_storage_path, created_at",
    )
    .order("created_at", { ascending: false })
    .limit(500);
  if (error) return { payments: [], error: error.message };
  const rows = (data ?? []) as Array<Omit<PaymentRow, "tutorId" | "tutorName" | "planLabel">>;
  const subIds = [...new Set(rows.map((r) => r.subscription_id))];
  const subMap = new Map<string, { tutor_id: string; plan_id: string }>();
  if (subIds.length > 0) {
    const { data: subs } = await sb
      .from("subscriptions")
      .select("id, tutor_id, plan_id")
      .in("id", subIds);
    for (const s of (subs ?? []) as Array<{
      id: string;
      tutor_id: string;
      plan_id: string;
    }>) {
      subMap.set(s.id, { tutor_id: s.tutor_id, plan_id: s.plan_id });
    }
  }
  const plansRes = await loadPlans(sb);
  const planMap = new Map<string, string>();
  if (!("error" in plansRes)) {
    for (const p of plansRes.plans) {
      planMap.set(p.id, `${p.name} (${p.slug})`);
    }
  }
  const names = await nameMap(
    sb,
    rows.map((r) => subMap.get(r.subscription_id)?.tutor_id ?? ""),
  );
  return {
    error: null,
    payments: rows.map((r) => {
      const sub = subMap.get(r.subscription_id);
      return {
        ...r,
        tutorId: sub?.tutor_id ?? null,
        tutorName: sub ? (names.get(sub.tutor_id) ?? "Unknown tutor") : "Unknown tutor",
        planLabel: sub ? (planMap.get(sub.plan_id) ?? "Plan") : "Plan",
      };
    }),
  };
}

export async function loadBookings(
  sb: SupabaseClient,
  opts?: { status?: string; paymentStatus?: string; limit?: number },
): Promise<{ bookings: BookingRowLite[]; error: string | null }> {
  let query = sb
    .from("bookings")
    .select(
      "id, tutor_id, student_id, status, payment_status, payment_reference, price_mmk, starts_at, created_at, cancel_reason",
    )
    .order("created_at", { ascending: false })
    .limit(opts?.limit ?? 500);
  if (opts?.status) query = query.eq("status", opts.status);
  if (opts?.paymentStatus) query = query.eq("payment_status", opts.paymentStatus);
  const { data, error } = await query;
  if (error) return { bookings: [], error: error.message };
  const rows = (data ?? []) as Array<
    Omit<BookingRowLite, "tutorName" | "studentName">
  >;
  const names = await nameMap(sb, [
    ...rows.map((r) => r.tutor_id ?? ""),
    ...rows.map((r) => r.student_id ?? ""),
  ]);
  return {
    error: null,
    bookings: rows.map((r) => ({
      ...r,
      tutorName: r.tutor_id ? (names.get(r.tutor_id) ?? "Unknown tutor") : "Unknown tutor",
      studentName: r.student_id
        ? (names.get(r.student_id) ?? "Unknown student")
        : "Unknown student",
    })),
  };
}

export async function loadIncome(sb: SupabaseClient): Promise<IncomeData> {
  const [p, b] = await Promise.all([loadPayments(sb), loadBookings(sb)]);
  return {
    readAt: new Date().toISOString(),
    payments: p.payments,
    paymentsError: p.error,
    bookings: b.bookings,
    bookingsError: b.error,
  };
}

/* ------------------------------ Outcome --------------------------------- */

export type ExpiredSubRow = {
  id: string;
  tutorName: string;
  planLabel: string;
  planPrice: number;
  ends_at: string | null;
  created_at: string;
};

export async function loadExpiredSubscriptions(
  sb: SupabaseClient,
): Promise<{ rows: ExpiredSubRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("subscriptions")
    .select("id, tutor_id, plan_id, ends_at, created_at")
    .eq("status", "expired")
    .order("ends_at", { ascending: false })
    .limit(500);
  if (error) return { rows: [], error: error.message };
  const rows = (data ?? []) as Array<{
    id: string;
    tutor_id: string;
    plan_id: string;
    ends_at: string | null;
    created_at: string;
  }>;
  const plansRes = await loadPlans(sb);
  const planMap = new Map<string, PlanRow>();
  if (!("error" in plansRes)) {
    for (const p of plansRes.plans) planMap.set(p.id, p);
  }
  const names = await nameMap(sb, rows.map((r) => r.tutor_id));
  return {
    error: null,
    rows: rows.map((r) => {
      const plan = planMap.get(r.plan_id);
      return {
        id: r.id,
        tutorName: names.get(r.tutor_id) ?? "Unknown tutor",
        planLabel: plan ? `${plan.name} (${plan.slug})` : "Plan",
        planPrice: plan?.price_mmk ?? 0,
        ends_at: r.ends_at,
        created_at: r.created_at,
      };
    }),
  };
}

/* ------------------------------ Controls -------------------------------- */

export type QueueItem = {
  tutorId: string;
  name: string;
  email: string;
  verificationStatus: string;
  isPublished: boolean;
  documents: Array<{
    id: string;
    document_type: string;
    status: string;
    created_at: string;
  }>;
  pendingDocuments: number;
};

export async function loadVerificationQueue(
  sb: SupabaseClient,
): Promise<{ queue: QueueItem[]; error: string | null }> {
  const [tutorsRes, docsRes] = await Promise.all([
    sb.from("tutor_profiles").select("profile_id, verification_status, is_published"),
    sb
      .from("tutor_documents")
      .select("id, tutor_id, document_type, status, created_at")
      .order("created_at", { ascending: false }),
  ]);
  if (tutorsRes.error || docsRes.error) {
    return {
      queue: [],
      error: (tutorsRes.error ?? docsRes.error)?.message ?? "Unknown error",
    };
  }
  type Doc = { id: string; tutor_id: string; document_type: string; status: string; created_at: string };
  const docs = (docsRes.data ?? []) as Doc[];
  const docsByTutor = new Map<string, Doc[]>();
  for (const d of docs) {
    const list = docsByTutor.get(d.tutor_id) ?? [];
    list.push(d);
    docsByTutor.set(d.tutor_id, list);
  }
  const tutors = (tutorsRes.data ?? []) as Array<{
    profile_id: string;
    verification_status: string;
    is_published: boolean;
  }>;
  const waiting = tutors.filter(
    (t) =>
      t.verification_status === "under_review" ||
      t.verification_status === "additional_info_required" ||
      (t.verification_status === "not_submitted" &&
        (docsByTutor.get(t.profile_id) ?? []).some((d) => d.status === "pending")),
  );
  const names = await nameMap(sb, waiting.map((t) => t.profile_id));
  const emails = new Map<string, string>();
  if (waiting.length > 0) {
    const { data } = await sb
      .from("profiles")
      .select("id, email")
      .in("id", waiting.map((t) => t.profile_id));
    for (const r of (data ?? []) as Array<{ id: string; email: string }>) {
      emails.set(r.id, r.email);
    }
  }
  return {
    error: null,
    queue: waiting.map((t) => {
      const tdocs = docsByTutor.get(t.profile_id) ?? [];
      return {
        tutorId: t.profile_id,
        name: names.get(t.profile_id) ?? "Tutor",
        email: emails.get(t.profile_id) ?? "",
        verificationStatus: t.verification_status,
        isPublished: t.is_published,
        documents: tdocs.map((d) => ({
          id: d.id,
          document_type: d.document_type,
          status: d.status,
          created_at: d.created_at,
        })),
        pendingDocuments: tdocs.filter((d) => d.status === "pending").length,
      };
    }),
  };
}

export type UserRow = {
  id: string;
  email: string;
  full_name: string | null;
  display_name: string | null;
  role: string;
  is_suspended: boolean;
  created_at: string;
};

export async function loadUsers(
  sb: SupabaseClient,
): Promise<{ users: UserRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("profiles")
    .select("id, email, full_name, display_name, role, is_suspended, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return { users: [], error: error.message };
  return { users: (data ?? []) as UserRow[], error: null };
}

export type AnnouncementRow = {
  id: string;
  title: string;
  body: string;
  audience: string;
  is_active: boolean;
  created_at: string;
};

export async function loadAnnouncements(
  sb: SupabaseClient,
): Promise<{ rows: AnnouncementRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("announcements")
    .select("id, title, body, audience, is_active, created_at")
    .order("created_at", { ascending: false });
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as AnnouncementRow[], error: null };
}

export type ContactRow = {
  id: string;
  name: string;
  email: string;
  subject: string | null;
  message: string;
  read_at: string | null;
  created_at: string;
};

export async function loadContactMessages(
  sb: SupabaseClient,
): Promise<{ rows: ContactRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("contact_messages")
    .select("id, name, email, subject, message, read_at, created_at")
    .order("created_at", { ascending: false })
    .limit(200);
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as ContactRow[], error: null };
}

export type ReportRow = {
  id: string;
  target_type: string;
  target_id: string;
  reason: string;
  details: string | null;
  status: string;
  created_at: string;
};

export async function loadReports(
  sb: SupabaseClient,
): Promise<{ rows: ReportRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("reports")
    .select("id, target_type, target_id, reason, details, status, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return { rows: [], error: error.message };
  return { rows: (data ?? []) as ReportRow[], error: null };
}

export type ReviewRow = {
  id: string;
  rating: number | null;
  body: string | null;
  status: string;
  created_at: string;
  tutorName: string;
  studentName: string;
};

export async function loadReviews(
  sb: SupabaseClient,
): Promise<{ rows: ReviewRow[]; error: string | null }> {
  const { data, error } = await sb
    .from("reviews")
    .select("id, tutor_id, student_id, rating, body, status, created_at")
    .order("created_at", { ascending: false })
    .limit(100);
  if (error) return { rows: [], error: error.message };
  const rows = (data ?? []) as Array<{
    id: string;
    tutor_id: string | null;
    student_id: string | null;
    rating: number | null;
    body: string | null;
    status: string;
    created_at: string;
  }>;
  const names = await nameMap(sb, [
    ...rows.map((r) => r.tutor_id ?? ""),
    ...rows.map((r) => r.student_id ?? ""),
  ]);
  return {
    error: null,
    rows: rows.map((r) => ({
      id: r.id,
      rating: r.rating,
      body: r.body,
      status: r.status,
      created_at: r.created_at,
      tutorName: r.tutor_id ? (names.get(r.tutor_id) ?? "Unknown tutor") : "Unknown tutor",
      studentName: r.student_id
        ? (names.get(r.student_id) ?? "Unknown student")
        : "Unknown student",
    })),
  };
}

/* ------------------------------ RPC writes ------------------------------ */

export type RpcOutcome = { ok: true } | { ok: false; message: string };

function rpcResult(data: unknown, error: { message: string } | null): RpcOutcome {
  if (error) return { ok: false, message: error.message };
  if (data && typeof data === "object" && "ok" in data) {
    const d = data as { ok: boolean; message?: string };
    if (d.ok === false) {
      return { ok: false, message: d.message ?? "The action was rejected." };
    }
  }
  return { ok: true };
}

export async function rpcVerifyPayment(
  sb: SupabaseClient,
  paymentId: string,
  approve: boolean,
  note: string,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("verify_subscription_payment", {
    p_payment_id: paymentId,
    p_approve: approve,
    p_note: note || null,
  });
  return rpcResult(data, error);
}

export async function rpcReviewVerification(
  sb: SupabaseClient,
  tutorId: string,
  decision: "approve" | "reject" | "request_info",
  note: string,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("review_verification", {
    p_tutor_id: tutorId,
    p_decision: decision,
    p_note: note || null,
  });
  return rpcResult(data, error);
}

export async function rpcSetSuspended(
  sb: SupabaseClient,
  userId: string,
  suspended: boolean,
  note: string,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("set_user_suspended", {
    p_user_id: userId,
    p_suspended: suspended,
    p_note: note || null,
  });
  return rpcResult(data, error);
}

export async function rpcUpdatePlanPrice(
  sb: SupabaseClient,
  planId: string,
  priceMmk: number,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("update_subscription_plan_price", {
    p_plan_id: planId,
    p_price_mmk: priceMmk,
  });
  return rpcResult(data, error);
}

export async function rpcResolveReport(
  sb: SupabaseClient,
  reportId: string,
  status: string,
  note: string,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("resolve_report", {
    p_report_id: reportId,
    p_status: status,
    p_note: note || null,
  });
  return rpcResult(data, error);
}

export async function rpcModerateReview(
  sb: SupabaseClient,
  reviewId: string,
  status: string,
): Promise<RpcOutcome> {
  const { data, error } = await sb.rpc("moderate_review", {
    p_review_id: reviewId,
    p_status: status,
  });
  return rpcResult(data, error);
}

export async function logAudit(
  sb: SupabaseClient,
  actorId: string,
  action: string,
  targetType: string,
  targetId: string | null,
  details: Record<string, unknown>,
): Promise<void> {
  try {
    await sb.rpc("log_audit_event", {
      p_actor_id: actorId,
      p_action: action,
      p_target_type: targetType,
      p_target_id: targetId,
      p_details: details,
    });
  } catch {
    // The in-portal change log still records the action.
  }
}
