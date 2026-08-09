"use strict";

const BASE = (process.env.QUICKPAY_API_URL || "https://quickpay.kotelek.dev").replace(/\/$/, "");
const SECRET = process.env.BOT_SECRET || "";
const TIMEOUT_MS = 10_000;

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
