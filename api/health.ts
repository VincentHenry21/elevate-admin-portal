import { createHmac, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

// Server-side health checks for the Elevate+ production site.
// GET /api/health runs the five route checks from the server and reports the
// real HTTP status, redirect target, and response time for each.
// Requires the gate cookie: without it, the endpoint answers 401, so the
// checks only run for someone who already passed the password gate.

const SITE_BASE = "https://elevate-plus.vercel.app";

const ROUTES: Array<{ path: string; label: string; expect: string }> = [
  { path: "/", label: "Home", expect: "200" },
  { path: "/tutors", label: "Tutors", expect: "200" },
  { path: "/pricing", label: "Pricing", expect: "200" },
  { path: "/login", label: "Login", expect: "200" },
  {
    path: "/student/dashboard",
    label: "Student dashboard (protected)",
    expect: "307 to /login",
  },
];

const COOKIE_NAME = "elevate_admin_gate";
const GATE_LABEL = "elevate-admin-gate-v1";

function sha256Hex(value: string): string {
  return createHmac("sha256", "gate-hash").update(value).digest("hex");
}

function signCookie(secret: string): string {
  return createHmac("sha256", secret).update(GATE_LABEL).digest("hex");
}

function isUnlocked(req: VercelRequest, secret: string): boolean {
  const cookieHeader = req.headers.cookie ?? "";
  const cookies = Object.fromEntries(
    cookieHeader.split(";").map((part) => {
      const idx = part.indexOf("=");
      if (idx < 0) return ["", ""];
      return [
        part.slice(0, idx).trim(),
        decodeURIComponent(part.slice(idx + 1).trim()),
      ];
    }),
  );
  const presented = cookies[COOKIE_NAME];
  if (!presented || !presented.startsWith("v1.")) return false;
  const expected = `v1.${signCookie(secret)}`;
  return timingSafeEqual(
    Buffer.from(sha256Hex(presented)),
    Buffer.from(sha256Hex(expected)),
  );
}

export default async function handler(
  req: VercelRequest,
  res: VercelResponse,
) {
  if (req.method !== "GET") {
    res.setHeader("Allow", "GET");
    res.status(405).json({ ok: false, error: "Method not allowed." });
    return;
  }
  const secret = process.env.ADMIN_PORTAL_PASSWORD ?? "";
  if (!secret) {
    res.status(503).json({
      ok: false,
      configured: false,
      error: "The admin password is not set on the server yet.",
    });
    return;
  }
  if (!isUnlocked(req, secret)) {
    res.status(401).json({
      ok: false,
      error: "Unlock the portal gate first.",
    });
    return;
  }

  const checks = await Promise.all(
    ROUTES.map(async (route) => {
      const started = Date.now();
      try {
        const response = await fetch(`${SITE_BASE}${route.path}`, {
          redirect: "manual",
          headers: { "user-agent": "ElevateAdminPortal/1.0 health check" },
        });
        const ms = Date.now() - started;
        const location = response.headers.get("location");
        const ok =
          route.path === "/student/dashboard"
            ? response.status === 307 && (location ?? "").includes("/login")
            : response.status === 200;
        return {
          path: route.path,
          label: route.label,
          expect: route.expect,
          status: response.status,
          location,
          ms,
          ok,
          error: null as string | null,
        };
      } catch (err) {
        return {
          path: route.path,
          label: route.label,
          expect: route.expect,
          status: null as number | null,
          location: null as string | null,
          ms: Date.now() - started,
          ok: false,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    }),
  );
  res.status(200).json({ ranAt: new Date().toISOString(), checks });
}
