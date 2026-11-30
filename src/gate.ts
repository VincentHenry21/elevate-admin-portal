// Client for the server-side password gate (/api/gate).
// The password itself is never stored in the browser: the server checks it
// against ADMIN_PORTAL_PASSWORD and answers with an httpOnly signed cookie.

export type GateStatus =
  | { state: "loading" }
  | { state: "not-configured" }
  | { state: "locked" }
  | { state: "unlocked" };

type GateStatusBody = {
  configured?: boolean;
  unlocked?: boolean;
  error?: string;
};

export async function fetchGateStatus(): Promise<GateStatus> {
  try {
    const res = await fetch("/api/gate");
    const body = (await res.json()) as GateStatusBody;
    if (!body.configured) return { state: "not-configured" };
    return body.unlocked ? { state: "unlocked" } : { state: "locked" };
  } catch {
    return { state: "locked" };
  }
}

export async function unlockGate(
  password: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  try {
    const res = await fetch("/api/gate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const body = (await res.json()) as GateStatusBody & { ok?: boolean };
    if (res.ok && body.ok) return { ok: true };
    if (res.status === 503) {
      return {
        ok: false,
        message:
          "The admin password is not set on the server yet. Set ADMIN_PORTAL_PASSWORD in the Vercel dashboard first.",
      };
    }
    return {
      ok: false,
      message: body.error ?? "That password did not unlock the portal.",
    };
  } catch {
    return { ok: false, message: "Could not reach the server. Try again." };
  }
}

export async function lockGate(): Promise<void> {
  try {
    await fetch("/api/gate", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "lock" }),
    });
  } catch {
    // The cookie clear is best effort; the session still expires.
  }
}
