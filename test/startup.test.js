"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");

const ENTRY = path.resolve(__dirname, "..", "src", "index.js");
const ROOT_ENTRY = path.resolve(__dirname, "..", "index.js");

function tempDir(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function run(script, cwd) {
  return spawnSync(process.execPath, ["-e", script], {
    cwd,
    env: { PATH: process.env.PATH, HOME: cwd, DISCORD_TOKEN: "", BOT_SECRET: "", QUICKPAY_API_URL: "" },
    encoding: "utf8",
    timeout: 20_000,
    killSignal: "SIGKILL",
  });
}

test("the entry file starts the bot even when a loader such as ts-node --esm owns require.main", () => {
  const cwd = tempDir("qp-entry-");
  try {
    const script = `process.argv[1] = ${JSON.stringify(ENTRY)}; require(${JSON.stringify(ENTRY)});`;
    const result = run(script, cwd);
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stdout, /\[start 1\/6\] quickpay-bot \d+\.\d+\.\d+ \(commit (?:[0-9a-f]{7}|unknown)\) on Node v\d+/);
    assert.match(result.stderr, /Missing required environment variables: DISCORD_TOKEN, BOT_SECRET, QUICKPAY_API_URL/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("the root index.js starts the bot exactly once, with node and under a loader", () => {
  const cwd = tempDir("qp-root-");
  try {
    for (const script of [
      `process.argv[1] = ${JSON.stringify(ROOT_ENTRY)}; require(${JSON.stringify(ROOT_ENTRY)});`,
      `require("node:module").runMain(${JSON.stringify(ROOT_ENTRY)});`,
    ]) {
      const result = run(script, cwd);
      assert.equal(result.status, 1, result.stdout + result.stderr);
      assert.equal((result.stdout.match(/\[start 1\/6\]/g) || []).length, 1, result.stdout);
      assert.match(result.stderr, /Missing required environment variables/);
    }
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("requiring the bot from another file does not start it", () => {
  const cwd = tempDir("qp-require-");
  try {
    const result = run(`const bot = require(${JSON.stringify(ENTRY)}); console.log(typeof bot.start, typeof bot.launchedDirectly);`, cwd);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "function function");
    assert.doesNotMatch(result.stdout + result.stderr, /\[start 1\/6\]/);
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true });
  }
});

test("launchedDirectly follows the script path when require.main is another module", () => {
  const { launchedDirectly } = require("../src/index");
  assert.equal(launchedDirectly(ENTRY, { filename: "/x/ts-node/dist/child/child-entrypoint.js" }), true);
  assert.equal(launchedDirectly(path.relative(process.cwd(), ENTRY), null), true);
  assert.equal(launchedDirectly(path.join(__dirname, "startup.test.js"), null), false);
  assert.equal(launchedDirectly(undefined, null), false);
  assert.equal(launchedDirectly("/does/not/exist.js", null), false);
});

test("missing state files are created with the structure each store writes, and existing data is never overwritten", () => {
  const dir = tempDir("qp-state-");
  const log = console.log;
  const warn = console.warn;
  console.log = () => {};
  console.warn = () => {};
  try {
    const { createGrantMemory } = require("../src/grants");
    const { createNoticeLog } = require("../src/notices");
    const { createRemovalQueue } = require("../src/removals");
    const data = path.join(dir, "data");
    const grants = path.join(data, "grants.json");
    const notices = path.join(data, "notices.json");
    const removals = path.join(data, "removals.json");

    createGrantMemory(grants);
    createNoticeLog(notices);
    createRemovalQueue(removals);
    assert.deepEqual(JSON.parse(fs.readFileSync(grants, "utf8")), {});
    assert.deepEqual(JSON.parse(fs.readFileSync(notices, "utf8")), {});
    assert.deepEqual(JSON.parse(fs.readFileSync(removals, "utf8")), { jobs: {}, orphans: {} });
    assert.ok(fs.existsSync(`${grants}.used`));

    const kept = {
      grants: JSON.stringify({ sale_1: { alreadyHad: false, at: Date.now(), guildId: "g", userId: "u", roleId: "r" } }),
      notices: JSON.stringify({ ntc_1: Date.now() }),
      removals: JSON.stringify({ jobs: {}, orphans: { sale_9: Date.now() } }),
    };
    fs.writeFileSync(grants, kept.grants);
    fs.writeFileSync(notices, kept.notices);
    fs.writeFileSync(removals, kept.removals);
    createGrantMemory(grants);
    createNoticeLog(notices);
    createRemovalQueue(removals);
    assert.equal(fs.readFileSync(grants, "utf8"), kept.grants);
    assert.equal(fs.readFileSync(notices, "utf8"), kept.notices);
    assert.equal(fs.readFileSync(removals, "utf8"), kept.removals);
  } finally {
    console.log = log;
    console.warn = warn;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
