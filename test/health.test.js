"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { healthReport, startHealthServer } = require("../src/health");

test("health is ok only with a ready gateway and a recent successful poll", () => {
  const now = Date.now();
  assert.equal(healthReport({ ready: true, lastPollAt: now - 1000 }, now).code, 200);
  assert.equal(healthReport({ ready: false, lastPollAt: now - 1000 }, now).code, 503);
  assert.equal(healthReport({ ready: true, lastPollAt: null }, now).code, 503);
  assert.equal(healthReport({ ready: true, lastPollAt: now - 10 * 60_000 }, now).code, 503);
  assert.equal(healthReport({ ready: true, lastPollAt: now, stopping: true }, now).body.status, "stopping");
  assert.equal(healthReport({ ready: false, lastPollAt: null }, now).body.status, "starting");
});

test("the health server answers /health and nothing else", async () => {
  let state = { ready: false, lastPollAt: null };
  const server = await startHealthServer({ port: 0, host: "127.0.0.1", status: () => state });
  try {
    const url = `http://127.0.0.1:${server.port}`;
    let res = await fetch(`${url}/health`);
    assert.equal(res.status, 503);
    state = { ready: true, lastPollAt: Date.now() };
    res = await fetch(`${url}/health`);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.status, "ok");
    assert.equal(body.gateway_ready, true);
    assert.equal(typeof body.last_poll_at, "string");
    assert.equal((await fetch(`${url}/`)).status, 404);
    assert.equal((await fetch(`${url}/health`, { method: "POST" })).status, 405);
  } finally {
    await server.close();
  }
});
