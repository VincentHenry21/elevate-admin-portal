import { createHmac, timingSafeEqual } from "node:crypto";
import type { VercelRequest, VercelResponse } from "@vercel/node";

// Server-side password gate for the Elevate+ admin portal.
//
// GET  /api/gate          -> { configured, unlocked }
// POST /api/gate { password } -> checks the password against the
//   ADMIN_PORTAL_PASSWORD env var (timing-safe) and, on success, sets an
//   httpOnly signed cookie valid for 12 hours.
// POST /api/gate { action: "lock" } -> clears the cookie.
//
// The password is never stored, logged, or returned. If the env var is not
// set, the gate reports configured: false and the portal shows the setup
// message instead of a password form.

const COOKIE_NAME = "elevate_admin_gate";
const COOKIE_MAX_AGE = 12 * 60 * 60; // 12 hours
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

function isSecure(req: VercelRequest): boolean {
  const proto = req.headers["x-forwarded-proto"];
  if (typeof proto === "string") return proto.split(",")[0]?.trim() === "https";
  const host = req.headers.host ?? "";
  return !host.startsWith("localhost") && !host.startsWith("127.0.0.1");
}

function setGateCookie(res: VercelResponse, req: VercelRequest, secret: string) {
  const value = `v1.${signCookie(secret)}`;
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE}`,
  ];
  if (isSecure(req)) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

function clearGateCookie(res: VercelResponse, req: VercelRequest) {
  const parts = [
    `${COOKIE_NAME}=`,
    "HttpOnly",
    "SameSite=Lax",
    "Path=/",
    "Max-Age=0",
  ];
  if (isSecure(req)) parts.push("Secure");
  res.setHeader("Set-Cookie", parts.join("; "));
}

type GateBody = {
  password?: unknown;
  action?: unknown;
};

export default function handler(req: VercelRequest, res: VercelResponse) {
  const secret = process.env.ADMIN_PORTAL_PASSWORD ?? "";

  if (req.method === "GET") {
    if (!secret) {
      res.status(200).json({ configured: false, unlocked: false });
      return;
    }
    res.status(200).json({ configured: true, unlocked: isUnlocked(req, secret) });
    return;
  }

  if (req.method === "POST") {
    const body = (req.body ?? {}) as GateBody;
    if (body.action === "lock") {
      clearGateCookie(res, req);
      res.status(200).json({ ok: true });
      return;
    }
    if (!secret) {
      res.status(503).json({
        ok: false,
        configured: false,
        error: "The admin password is not set on the server yet.",
      });
      return;
    }
    const password =
      typeof body.password === "string" ? body.password : "";
    const match =
      password.length > 0 &&
      timingSafeEqual(
        Buffer.from(sha256Hex(password)),
        Buffer.from(sha256Hex(secret)),
      );
    if (!match) {
      res.status(401).json({
        ok: false,
        configured: true,
        error: "That password did not unlock the portal.",
      });
      return;
    }
    setGateCookie(res, req, secret);
    res.status(200).json({ ok: true, configured: true });
    return;
  }

  res.setHeader("Allow", "GET, POST");
  res.status(405).json({ ok: false, error: "Method not allowed." });
}
