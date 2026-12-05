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
