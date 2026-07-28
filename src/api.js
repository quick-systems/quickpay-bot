"use strict";

// Server-to-server client for the quickpay backend. Every call carries the
// shared BOT_SECRET so the /api/bot/* routes trust it.
const BASE = (process.env.QUICKPAY_API_URL || "https://quickpay.kotelek.dev").replace(/\/$/, "");
const SECRET = process.env.BOT_SECRET || "";
const TIMEOUT_MS = 10_000;

/**
 * Always resolves to an object with an `error` flag — callers never have to
 * wrap this in a try/catch.
 *
 * The HTTP status is checked before the body is trusted. Parsing the response
 * and returning it regardless of status means a 401 or a 500 arrives looking
 * like data, and the caller only notices if the error page happens to be JSON
 * with the right shape. On `error: true` the status is included so callers can
 * tell "unreachable" (0) from "rejected" (4xx/5xx).
 */
async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(BASE + path, {
      method,
      headers: {
        "x-bot-secret": SECRET,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      // Without a deadline a hung request stalls the delivery loop forever.
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
    return {
      error: true,
      status: 0,
      message: timedOut ? "Request timed out" : `Could not reach quickpay: ${error?.message || error}`,
    };
  }

  // A body is not guaranteed: error pages can be HTML, and some responses are
  // empty. Parse defensively and fall back to the status.
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }

  if (!res.ok) {
    return {
      error: true,
      status: res.status,
      message: payload?.message || `Request failed (${res.status})`,
    };
  }

  return payload ?? { error: false };
}

module.exports = { api, BASE };
