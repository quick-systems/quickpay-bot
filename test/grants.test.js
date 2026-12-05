"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createGrantMemory } = require("../src/grants");

test("pre-grant role state survives a restart and is cleared after completion", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "nested", "grants.json");
  try {
    const first = createGrantMemory(file);
    assert.equal(first.get("sale_1"), undefined);
    assert.equal(first.remember("sale_1", false), true);
    assert.equal(first.remember("sale_1", true), true);
    assert.equal(first.get("sale_1"), false);

    const afterRestart = createGrantMemory(file);
    assert.equal(afterRestart.get("sale_1"), false);
    afterRestart.forget("sale_1");
    assert.equal(createGrantMemory(file).get("sale_1"), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("stale or malformed grant records are ignored", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  try {
    fs.writeFileSync(file, JSON.stringify({ old: { alreadyHad: true, at: 0 }, bad: { alreadyHad: "yes", at: Date.now() } }));
    const memory = createGrantMemory(file);
    assert.equal(memory.problem, null);
    assert.equal(memory.get("old"), undefined);
    assert.equal(memory.get("bad"), undefined);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing grant file starts empty and is not a problem", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const warn = console.warn;
  console.warn = () => {};
  try {
    const memory = createGrantMemory(path.join(dir, "grants.json"));
    assert.equal(memory.problem, null);
    assert.equal(memory.remember("sale_1", false), true);
  } finally {
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a failed save does not leave the grant in memory", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const locked = path.join(dir, "locked");
  fs.mkdirSync(locked);
  const errors = console.error;
  const warn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    const memory = createGrantMemory(path.join(locked, "grants.json"));
    assert.equal(memory.problem, null);
    fs.chmodSync(locked, 0o500);
    assert.equal(memory.remember("sale_1", false), false);
    assert.equal(memory.get("sale_1"), undefined);

    const blocker = path.join(dir, "blocker");
    fs.writeFileSync(blocker, "");
    const unreadable = createGrantMemory(path.join(blocker, "grants.json"));
    assert.match(unreadable.problem, /could not be read/);
    assert.equal(unreadable.remember("sale_1", false), false);
  } finally {
    console.error = errors;
    console.warn = warn;
    fs.chmodSync(locked, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a grant the bot made for another sale is recognised for the same buyer and role", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  try {
    const memory = createGrantMemory(file);
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    memory.remember("sale_1", false, owner);
    memory.remember("sale_2", true, owner);
    assert.equal(memory.grantedFor("g", "u", "r", "sale_3"), true);
    assert.equal(memory.grantedFor("g", "u", "r", "sale_1"), false);
    assert.equal(memory.grantedFor("g", "u", "other", "sale_3"), false);
    assert.equal(createGrantMemory(file).grantedFor("g", "u", "r", "sale_3"), true);
    memory.forget("sale_1");
    assert.equal(memory.grantedFor("g", "u", "r", "sale_3"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("overwrite replaces a fresh record and restores it when the save fails", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  const errors = console.error;
  try {
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    const memory = createGrantMemory(file);
    assert.equal(memory.remember("sale_1", true, owner), true);
    assert.equal(memory.remember("sale_1", false, owner), true);
    assert.equal(memory.get("sale_1"), true);
    assert.equal(memory.overwrite("sale_1", false, owner), true);
    assert.equal(memory.get("sale_1"), false);
    assert.equal(createGrantMemory(file).get("sale_1"), false);

    console.error = () => {};
    fs.chmodSync(dir, 0o500);
    assert.equal(memory.overwrite("sale_1", true, owner), false);
    assert.equal(memory.get("sale_1"), false);
    assert.equal(memory.overwrite("sale_2", false, owner), false);
    assert.equal(memory.get("sale_2"), undefined);
  } finally {
    console.error = errors;
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a record of a role the bot added is kept past 30 days, while an old held-before record is dropped", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  try {
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    fs.writeFileSync(file, JSON.stringify({ added: { alreadyHad: false, at: 0, ...owner }, before: { alreadyHad: true, at: 0, ...owner } }));
    const memory = createGrantMemory(file);
    assert.equal(memory.get("added"), false);
    assert.equal(memory.get("before"), undefined);
    assert.equal(memory.remember("added", true, owner), true);
    assert.equal(memory.get("added"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const [label, content] of [
  ["truncated", "{\"sale_1\": {\"alreadyHad\": false"],
  ["empty", ""],
  ["not an object", "[]"],
]) {
  test(`${label} grant state fails closed and is left untouched`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
    const file = path.join(dir, "grants.json");
    const errors = console.error;
    console.error = () => {};
    try {
      fs.writeFileSync(file, content);
      const memory = createGrantMemory(file);
      assert.match(memory.problem, /could not be parsed/);
      assert.equal(memory.remember("sale_2", false), false);
      assert.equal(memory.overwrite("sale_2", false), false);
      memory.forget("sale_1");
      assert.equal(memory.get("sale_2"), undefined);
      assert.deepEqual(fs.readdirSync(dir), ["grants.json"]);
      assert.equal(fs.readFileSync(file, "utf8"), content);
      assert.match(createGrantMemory(file).problem, /could not be parsed/);
    } finally {
      console.error = errors;
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

test("grant state that exists but cannot be read fails closed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  const errors = console.error;
  console.error = () => {};
  try {
    fs.mkdirSync(file);
    const memory = createGrantMemory(file);
    assert.match(memory.problem, /could not be read/);
    assert.equal(memory.remember("sale_1", false), false);
  } finally {
    console.error = errors;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an old record of a role the bot added still answers for its own sale but no longer marks other sales", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  try {
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    fs.writeFileSync(
      file,
      JSON.stringify({
        stale: { alreadyHad: false, at: Date.now() - 31 * 24 * 60 * 60 * 1000, ...owner },
      })
    );
    const memory = createGrantMemory(file);
    assert.equal(memory.get("stale"), false);
    assert.equal(memory.grantedFor("g", "u", "r", "other"), false);
    assert.equal(memory.remember("fresh", false, owner), true);
    assert.equal(memory.grantedFor("g", "u", "r", "other"), true);
    assert.equal(memory.grantedFor("g", "u", "r", "fresh"), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("only a role add the bot saw succeed is remembered as added, across a restart", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  const errors = console.error;
  try {
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    const memory = createGrantMemory(file);
    assert.equal(memory.markAdded("none"), false);
    assert.equal(memory.remember("before", true, owner), true);
    assert.equal(memory.markAdded("before"), false);
    assert.equal(memory.added("before"), false);

    assert.equal(memory.remember("sale_1", false, owner), true);
    assert.equal(memory.added("sale_1"), false);
    assert.equal(createGrantMemory(file).added("sale_1"), false);
    assert.equal(memory.markAdded("sale_1"), true);
    assert.equal(memory.added("sale_1"), true);
    assert.equal(createGrantMemory(file).added("sale_1"), true);
    assert.equal(createGrantMemory(file).get("sale_1"), false);

    assert.equal(memory.remember("sale_2", false, owner), true);
    console.error = () => {};
    fs.chmodSync(dir, 0o500);
    assert.equal(memory.markAdded("sale_2"), false);
    assert.equal(memory.added("sale_2"), false);
  } finally {
    console.error = errors;
    fs.chmodSync(dir, 0o700);
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a grant file deleted after the bot saved one fails closed until it is restored or its marker is removed", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  const errors = console.error;
  const warn = console.warn;
  console.error = () => {};
  console.warn = () => {};
  try {
    const owner = { guildId: "g", userId: "u", roleId: "r" };
    assert.equal(createGrantMemory(file).remember("sale_1", false, owner), true);
    const good = fs.readFileSync(file, "utf8");
    assert.deepEqual(fs.readdirSync(dir).sort(), ["grants.json", "grants.json.used"]);

    fs.rmSync(file);
    const missing = createGrantMemory(file);
    assert.match(missing.problem, /is missing/);
    assert.equal(missing.remember("sale_2", false, owner), false);
    assert.equal(fs.existsSync(file), false);

    fs.writeFileSync(file, good);
    const restored = createGrantMemory(file);
    assert.equal(restored.problem, null);
    assert.equal(restored.get("sale_1"), false);

    fs.rmSync(file);
    fs.rmSync(`${file}.used`);
    const fresh = createGrantMemory(file);
    assert.equal(fresh.problem, null);
    assert.equal(fresh.get("sale_1"), undefined);
  } finally {
    console.error = errors;
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an existing grant file from before the marker existed gets one on load", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-grants-"));
  const file = path.join(dir, "grants.json");
  const errors = console.error;
  console.error = () => {};
  try {
    fs.writeFileSync(file, "{}");
    assert.equal(createGrantMemory(file).problem, null);
    assert.equal(fs.existsSync(`${file}.used`), true);
    fs.rmSync(file);
    assert.match(createGrantMemory(file).problem, /is missing/);
  } finally {
    console.error = errors;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
