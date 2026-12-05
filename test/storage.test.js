"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { quarantine, writeFileDurable } = require("../src/storage");
const { createRemovalQueue } = require("../src/removals");

test("durable writes fsync a temp file, rename it into place and leave nothing behind", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-store-"));
  const file = path.join(dir, "nested", "state.json");
  const calls = [];
  const original = { fsyncSync: fs.fsyncSync, renameSync: fs.renameSync };
  fs.fsyncSync = (fd) => {
    calls.push("fsync");
    return original.fsyncSync(fd);
  };
  fs.renameSync = (from, to) => {
    calls.push("rename");
    return original.renameSync(from, to);
  };
  try {
    writeFileDurable(file, '{"a":1}');
    writeFileDurable(file, '{"a":2}');
  } finally {
    Object.assign(fs, original);
  }
  try {
    assert.equal(fs.readFileSync(file, "utf8"), '{"a":2}');
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ["state.json"]);
    assert.deepEqual(calls.slice(0, 3), ["fsync", "rename", "fsync"]);
    assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed durable write keeps the old file and removes the temp file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-store-"));
  const file = path.join(dir, "state.json");
  const rename = fs.renameSync;
  try {
    writeFileDurable(file, "old");
    fs.renameSync = () => {
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    };
    assert.throws(() => writeFileDurable(file, "new"), /disk full/);
    fs.renameSync = rename;
    assert.equal(fs.readFileSync(file, "utf8"), "old");
    assert.deepEqual(fs.readdirSync(dir), ["state.json"]);
  } finally {
    fs.renameSync = rename;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("quarantine moves a damaged file to a timestamped .corrupt name", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-store-"));
  const file = path.join(dir, "notices.json");
  try {
    fs.writeFileSync(file, "{broken");
    const moved = quarantine(file);
    assert.match(path.basename(moved), /^notices\.json\.corrupt-\d{4}-\d{2}-\d{2}T/);
    assert.equal(fs.readFileSync(moved, "utf8"), "{broken");
    assert.equal(fs.existsSync(file), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("the role removal queue survives a restart and a damaged queue is moved aside, not silently dropped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-store-"));
  const file = path.join(dir, "removals.json");
  const errors = console.error;
  const logged = [];
  try {
    const queue = createRemovalQueue(file);
    assert.equal(queue.add("sale_1", { guildId: "g", userId: "u", roleId: "r", reason: "disputed" }), true);
    const first = queue.failed("sale_1");
    assert.equal(first.delay, 60_000);
    assert.equal(queue.failed("sale_1").delay, 120_000);
    const reloaded = createRemovalQueue(file);
    assert.equal(reloaded.get("sale_1").attempts, 2);
    assert.equal(reloaded.due().length, 0);
    assert.equal(reloaded.due(Date.now() + 3 * 60_000).length, 1);
    reloaded.release("g");
    assert.equal(reloaded.due().length, 1);

    fs.writeFileSync(file, '{"jobs":');
    console.error = (...args) => logged.push(args.join(" "));
    const damaged = createRemovalQueue(file);
    assert.equal(damaged.list().length, 0);
    assert.ok(fs.readdirSync(dir).some((name) => name.startsWith("removals.json.corrupt-")));
    assert.match(logged.join("\n"), /damaged/);
  } finally {
    console.error = errors;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
