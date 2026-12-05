"use strict";

const BASE = (process.env.QUICKPAY_API_URL || "https://quickpay.kotelek.dev").replace(/\/$/, "");

{
  const url = new URL(BASE);
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new Error("QUICKPAY_API_URL must use https");
  }
}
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
      redirect: "error",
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
      ...(payload?.held === true
        ? { held: true, reason: typeof payload.reason === "string" ? payload.reason : null, keep_role: payload.keep_role === true }
        : {}),
    };
  }

  return payload ?? { error: false };
}

module.exports = { api, BASE };
