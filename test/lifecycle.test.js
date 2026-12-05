"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");

const { createLifecycle } = require("../src/lifecycle");

function quiet() {
  const saved = [console.log, console.warn, console.error];
  console.log = () => {};
  console.warn = () => {};
  console.error = () => {};
  return () => {
    [console.log, console.warn, console.error] = saved;
  };
}

test("SIGTERM stops the loops, waits for work in flight, then flushes, disconnects, unlocks and exits 0", async () => {
  const restore = quiet();
  try {
    const order = [];
    let exited;
    const done = new Promise((resolve) => {
      exited = resolve;
    });
    const life = createLifecycle({ timeoutMs: 1000, exit: (code) => exited(code) });
    const proc = new EventEmitter();
    life.installSignalHandlers(proc);
    life.track(new Promise((resolve) => setTimeout(() => {
      order.push("in-flight finished");
      resolve();
    }, 50)));
    life.onStop("stop polling", () => order.push("stop polling"));
    life.onFinal("flush", () => order.push("flush"));
    life.onFinal("destroy", async () => order.push("destroy"));
    life.onFinal("release lock", () => order.push("release lock"));
    proc.emit("SIGTERM");
    proc.emit("SIGINT");
    assert.equal(await done, 0);
    assert.deepEqual(order, ["stop polling", "in-flight finished", "flush", "destroy", "release lock"]);
  } finally {
    restore();
  }
});

test("work that never finishes does not block shutdown past the timeout", async () => {
  const restore = quiet();
  try {
    let exited;
    const done = new Promise((resolve) => {
      exited = resolve;
    });
    const life = createLifecycle({ timeoutMs: 50, stepTimeoutMs: 50, exit: (code) => exited(code) });
    const released = [];
    life.track(new Promise(() => {}));
    life.onFinal("hangs", () => new Promise(() => {}));
    life.onFinal("release lock", () => released.push(true));
    const started = Date.now();
    life.shutdown(0, "test");
    assert.equal(await done, 0);
    assert.deepEqual(released, [true]);
    assert.ok(Date.now() - started < 2000);
  } finally {
    restore();
  }
});

test("an uncaught exception is logged and shuts down with a non-zero exit, a rejection is only logged", async () => {
  const restore = quiet();
  try {
    let exited;
    const done = new Promise((resolve) => {
      exited = resolve;
    });
    const life = createLifecycle({ timeoutMs: 50, exit: (code) => exited(code) });
    const proc = new EventEmitter();
    life.installSignalHandlers(proc);
    proc.emit("unhandledRejection", new Error("transient"));
    assert.equal(life.stopping, false);
    proc.emit("uncaughtException", new Error("boom"));
    assert.equal(await done, 1);
  } finally {
    restore();
  }
});
