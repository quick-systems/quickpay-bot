"use strict";

const { checkApiUrl } = require("./config");

const TIMEOUT_MS = 10_000;
const RETRIES = 2;
const BACKOFF_MS = 500;
const MAX_RETRY_AFTER_MS = 5_000;
const RETRY_ANY_METHOD = new Set([429, 503]);
const RETRY_SAFE_METHOD = new Set([429, 502, 503, 504]);
const NOT_SENT = new Set(["ECONNREFUSED", "ENOTFOUND", "EAI_AGAIN", "ENETUNREACH", "EHOSTUNREACH", "UND_ERR_CONNECT_TIMEOUT"]);

const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function retryAfterMs(res) {
  const header = res.headers?.get?.("retry-after");
  if (!header) return null;
  const seconds = Number(header);
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
  const date = Date.parse(header);
  return Number.isFinite(date) ? Math.max(0, date - Date.now()) : null;
}

function createApi({ baseUrl, secret, timeoutMs = TIMEOUT_MS, retries = RETRIES, sleep = defaultSleep } = {}) {
  const base = checkApiUrl(baseUrl);
  const key = typeof secret === "string" ? secret : "";

  async function once(path, { method, body }) {
    const safe = method === "GET" || method === "HEAD";
    let res;
    try {
      res = await fetch(base + path, {
        method,
        headers: {
          "x-bot-secret": key,
          Accept: "application/json",
          ...(body ? { "Content-Type": "application/json" } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error?.name === "TimeoutError" || error?.name === "AbortError";
      const code = error?.cause?.code;
      return {
        retry: safe || (!timedOut && NOT_SENT.has(code)),
        value: {
          error: true,
          status: 0,
          message: timedOut ? "Request timed out" : `Could not reach quickpay: ${code || error?.message || error}`,
        },
      };
    }

    let payload = null;
    try {
      payload = await res.json();
    } catch {
      payload = null;
    }

    if (!res.ok) {
      const wait = retryAfterMs(res);
      const retryable = (safe ? RETRY_SAFE_METHOD : RETRY_ANY_METHOD).has(res.status);
      return {
        retry: retryable && (wait === null || wait <= MAX_RETRY_AFTER_MS),
        wait,
        value: {
          error: true,
          status: res.status,
          message: payload?.message || `Request failed (${res.status})`,
          ...(payload?.held === true
            ? { held: true, reason: typeof payload.reason === "string" ? payload.reason : null, keep_role: payload.keep_role === true }
            : {}),
        },
      };
    }

    return { retry: false, value: payload ?? { error: false } };
  }

  async function api(path, { method = "GET", body } = {}) {
    for (let attempt = 0; ; attempt++) {
      const result = await once(path, { method, body });
      if (!result.retry || attempt >= retries) return result.value;
      const backoff = BACKOFF_MS * 2 ** attempt + Math.floor(Math.random() * BACKOFF_MS);
      await sleep(Math.max(backoff, result.wait ?? 0));
    }
  }

  return { api, BASE: base };
}

const { api, BASE } = createApi({
  baseUrl: process.env.QUICKPAY_API_URL || "https://quickpay.kotelek.dev",
  secret: process.env.BOT_SECRET,
});

module.exports = { api, BASE, createApi };
