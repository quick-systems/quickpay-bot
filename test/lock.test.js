"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { LockError, acquireLock } = require("../src/lock");

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "qp-lock-"));
}

function quietWarn() {
  const warn = console.warn;
  console.warn = () => {};
  return () => {
    console.warn = warn;
  };
}

test("a second instance on the same data directory is refused while the first holds the lock", () => {
  const dir = tempDir();
  const file = path.join(dir, "bot.lock");
  try {
    const first = acquireLock(file);
    const info = JSON.parse(fs.readFileSync(file, "utf8"));
    assert.equal(info.pid, process.pid);
    assert.equal(info.hostname, os.hostname());
    assert.equal(typeof info.startedAt, "string");
    assert.throws(() => acquireLock(file, { pid: process.pid + 100000 }), (error) => error instanceof LockError && /Only one instance/.test(error.message));
    first.release();
    assert.equal(fs.existsSync(file), false);
    const second = acquireLock(file);
    second.release();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a lock left by a dead process on the same host is taken over", () => {
  const dir = tempDir();
  const file = path.join(dir, "bot.lock");
  const restore = quietWarn();
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: 2 ** 22 + 12345, hostname: os.hostname(), startedAt: "then", token: "old" }));
    const lock = acquireLock(file);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).pid, process.pid);
    lock.release();
  } finally {
    restore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a lock from another host is respected while its heartbeat is fresh and taken over once it is stale", () => {
  const dir = tempDir();
  const file = path.join(dir, "bot.lock");
  const restore = quietWarn();
  try {
    fs.writeFileSync(file, JSON.stringify({ pid: process.pid, hostname: "other-host", startedAt: "then", token: "old" }));
    assert.throws(() => acquireLock(file), /other-host/);
    const old = new Date(Date.now() - 10 * 60_000);
    fs.utimesSync(file, old, old);
    const lock = acquireLock(file);
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).hostname, os.hostname());
    lock.release();
  } finally {
    restore();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("release never removes a lock another instance owns, and a stolen lock is reported", () => {
  const dir = tempDir();
  const file = path.join(dir, "bot.lock");
  try {
    const lost = [];
    const lock = acquireLock(file, { onLost: (reason) => lost.push(reason) });
    fs.writeFileSync(file, JSON.stringify({ pid: 1, hostname: "x", startedAt: "now", token: "someone-else" }));
    lock.heartbeat();
    assert.equal(lost.length, 1);
    lock.release();
    assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).token, "someone-else");
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the heartbeat refreshes the lock time", () => {
  const dir = tempDir();
  const file = path.join(dir, "bot.lock");
  try {
    const lock = acquireLock(file);
    const old = new Date(Date.now() - 10 * 60_000);
    fs.utimesSync(file, old, old);
    lock.heartbeat();
    assert.ok(Date.now() - fs.statSync(file).mtimeMs < 60_000);
    lock.release();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
