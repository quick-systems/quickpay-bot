"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const API = path.join(__dirname, "..", "src", "api.js");

function load(url) {
  delete require.cache[require.resolve(API)];
  const previous = process.env.QUICKPAY_API_URL;
  if (url === undefined) delete process.env.QUICKPAY_API_URL;
  else process.env.QUICKPAY_API_URL = url;
  try {
    return require(API);
  } finally {
    if (previous === undefined) delete process.env.QUICKPAY_API_URL;
    else process.env.QUICKPAY_API_URL = previous;
  }
}

test("the bot refuses to send its secret over plain http to a remote host", () => {
  assert.throws(() => load("http://quickpay.example"), /https/);
  assert.doesNotThrow(() => load("https://quickpay.example"));
  assert.doesNotThrow(() => load("http://localhost:3000"));
  assert.doesNotThrow(() => load(undefined));
});

test("the bot never follows redirects with its secret", async () => {
  const seen = [];
  const original = global.fetch;
  global.fetch = async (url, options) => {
    seen.push(options);
    return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  };
  try {
    const mod = load("https://quickpay.example");
    const call = typeof mod === "function" ? mod : mod.api;
    await call("/api/bot/products?guild_id=1");
  } finally {
    global.fetch = original;
  }
  assert.equal(seen[0].redirect, "error");
});

test("a held refusal keeps its reason so the bot can tell it apart from a failure", async () => {
  const original = global.fetch;
  global.fetch = async () =>
    new Response(JSON.stringify({ error: true, held: true, reason: "disputed", keep_role: true, message: "held" }), {
      status: 409,
      headers: { "content-type": "application/json" },
    });
  try {
    const { api } = load("https://quickpay.example");
    assert.deepEqual(await api("/api/bot/deliveries/complete", { method: "POST", body: { sale_id: "s" } }), {
      error: true,
      status: 409,
      message: "held",
      held: true,
      reason: "disputed",
      keep_role: true,
    });
  } finally {
    global.fetch = original;
  }
});

const { createApi } = require(API);

function scripted(responses) {
  const seen = [];
  const original = global.fetch;
  global.fetch = async (url, options) => {
    seen.push({ url, options });
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body ?? {}), {
      status: next.status ?? 200,
      headers: { "content-type": "application/json", ...(next.headers ?? {}) },
    });
  };
  return { seen, restore: () => (global.fetch = original) };
}

const noSleep = { sleep: async () => {} };

test("a poll that hits a gateway error or a dropped connection is retried a bounded number of times", async () => {
  const net = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNRESET" } });
  const { seen, restore } = scripted([{ status: 503 }, net, { body: { deliveries: [] } }]);
  try {
    const { api } = createApi({ baseUrl: "https://quickpay.example", secret: "s", ...noSleep });
    assert.deepEqual(await api("/api/bot/deliveries"), { deliveries: [] });
    assert.equal(seen.length, 3);
  } finally {
    restore();
  }

  const failing = scripted([{ status: 502 }, { status: 502 }, { status: 502 }, { status: 502 }]);
  try {
    const { api } = createApi({ baseUrl: "https://quickpay.example", secret: "s", ...noSleep });
    const res = await api("/api/bot/deliveries");
    assert.equal(res.error, true);
    assert.equal(res.status, 502);
    assert.equal(failing.seen.length, 3);
  } finally {
    failing.restore();
  }
});

test("a POST is only retried when quickpay surely did not process it", async () => {
  const timeout = Object.assign(new Error("timed out"), { name: "TimeoutError" });
  for (const first of [timeout, { status: 500 }, { status: 502 }, { status: 409, body: { message: "conflict" } }]) {
    const { seen, restore } = scripted([first, { body: { ok: true } }]);
    try {
      const { api } = createApi({ baseUrl: "https://quickpay.example", secret: "s", ...noSleep });
      const res = await api("/api/bot/deliveries/complete", { method: "POST", body: { sale_id: "x" } });
      assert.equal(res.error, true);
      assert.equal(seen.length, 1);
    } finally {
      restore();
    }
  }
  const refused = Object.assign(new TypeError("fetch failed"), { cause: { code: "ECONNREFUSED" } });
  for (const first of [refused, { status: 503 }, { status: 429, headers: { "retry-after": "1" } }]) {
    const { seen, restore } = scripted([first, { body: { ok: true } }]);
    try {
      const { api } = createApi({ baseUrl: "https://quickpay.example", secret: "s", ...noSleep });
      assert.deepEqual(await api("/api/bot/deliveries/complete", { method: "POST", body: { sale_id: "x" } }), { ok: true });
      assert.equal(seen.length, 2);
    } finally {
      restore();
    }
  }
});

test("a long Retry-After is left to the poll backoff instead of blocking", async () => {
  const { seen, restore } = scripted([{ status: 429, headers: { "retry-after": "120" } }, { body: {} }]);
  try {
    const { api } = createApi({ baseUrl: "https://quickpay.example", secret: "s", ...noSleep });
    const res = await api("/api/bot/deliveries");
    assert.equal(res.status, 429);
    assert.equal(seen.length, 1);
  } finally {
    restore();
  }
});

test("errors from quickpay calls never carry the secret or request headers", async () => {
  const secret = "super-secret-bot-key";
  const net = Object.assign(new TypeError("fetch failed"), { cause: { code: "ENOTFOUND" } });
  const { seen, restore } = scripted([net, net, net]);
  try {
    const { api } = createApi({ baseUrl: "https://quickpay.example", secret, ...noSleep });
    const res = await api("/api/bot/deliveries");
    assert.equal(seen[0].options.headers["x-bot-secret"], secret);
    assert.ok(!JSON.stringify(res).includes(secret));
    assert.ok(!JSON.stringify(res).toLowerCase().includes("x-bot-secret"));
    assert.match(res.message, /ENOTFOUND/);
  } finally {
    restore();
  }
});
