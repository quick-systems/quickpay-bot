"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const FIXTURE = path.join(__dirname, "fixtures", "fake-bot.js");
const SECRET = "process-test-secret-value";
const TOKEN = "process-test-token-value";

function launch(dataDir, extra = {}) {
  const env = {
    PATH: process.env.PATH,
    DISCORD_TOKEN: TOKEN,
    BOT_SECRET: SECRET,
    QUICKPAY_API_URL: "http://localhost:9",
    DATA_DIR: dataDir,
    SHUTDOWN_TIMEOUT_MS: "5000",
    ...extra,
  };
  for (const [key, value] of Object.entries(env)) if (value === undefined) delete env[key];
  const child = spawn(process.execPath, [FIXTURE], { env, stdio: ["ignore", "pipe", "pipe"] });
  const out = { stdout: "", stderr: "" };
  child.stdout.on("data", (chunk) => (out.stdout += chunk));
  child.stderr.on("data", (chunk) => (out.stderr += chunk));
  const exited = new Promise((resolve) => child.on("exit", (code, signal) => resolve({ code, signal })));
  const waitFor = (pattern, ms = 10_000) =>
    new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`timed out waiting for ${pattern}\n${out.stdout}\n${out.stderr}`)), ms);
      const check = () => {
        if (pattern.test(out.stdout)) {
          clearTimeout(timer);
          resolve();
        } else setTimeout(check, 20);
      };
      check();
    });
  return { child, out, exited, waitFor };
}

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), "qp-proc-"));
}

test("a second instance on the same data directory refuses to start, and SIGTERM stops the first cleanly", async () => {
  const dir = tempDir();
  const first = launch(dir);
  try {
    await first.waitFor(/fake poll done/);
    assert.equal(fs.existsSync(path.join(dir, "bot.lock")), true);

    const second = launch(dir);
    const refused = await second.exited;
    assert.equal(refused.code, 1);
    assert.match(second.out.stderr, /Another quickpay-bot instance holds/);
    assert.doesNotMatch(second.out.stdout, /Logged in/);

    first.child.kill("SIGTERM");
    const stopped = await first.exited;
    assert.equal(stopped.code, 0);
    assert.match(first.out.stdout, /shutting down \(SIGTERM\)/);
    assert.match(first.out.stdout, /fake client destroyed/);
    assert.equal(fs.existsSync(path.join(dir, "bot.lock")), false);
    for (const text of [first.out.stdout, first.out.stderr, second.out.stdout, second.out.stderr]) {
      assert.ok(!text.includes(SECRET));
      assert.ok(!text.includes(TOKEN));
    }
  } finally {
    first.child.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("SIGTERM during a poll waits for it to finish before exiting", async () => {
  const dir = tempDir();
  const bot = launch(dir, { FAKE_POLL_DELAY_MS: "600" });
  try {
    await bot.waitFor(/Logged in/);
    await new Promise((resolve) => setTimeout(resolve, 100));
    bot.child.kill("SIGTERM");
    const stopped = await bot.exited;
    assert.equal(stopped.code, 0);
    const text = bot.out.stdout;
    assert.ok(text.indexOf("fake poll done") > text.indexOf("shutting down"));
    assert.ok(text.indexOf("fake client destroyed") > text.indexOf("fake poll done"));
  } finally {
    bot.child.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("an uncaught exception shuts the bot down with a non-zero exit and releases the lock", async () => {
  const dir = tempDir();
  const bot = launch(dir, { FAKE_CRASH_AFTER_MS: "300" });
  try {
    const stopped = await bot.exited;
    assert.equal(stopped.code, 1);
    assert.match(bot.out.stderr, /uncaught exception/);
    assert.equal(fs.existsSync(path.join(dir, "bot.lock")), false);
  } finally {
    bot.child.kill("SIGKILL");
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a missing required variable exits non-zero naming it without printing secrets", async () => {
  const dir = tempDir();
  const bot = launch(dir, { BOT_SECRET: undefined });
  try {
    const stopped = await bot.exited;
    assert.equal(stopped.code, 1);
    assert.match(bot.out.stderr, /BOT_SECRET/);
    assert.ok(!bot.out.stderr.includes(TOKEN));
    assert.equal(fs.existsSync(path.join(dir, "bot.lock")), false);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("a remote plain http QUICKPAY_API_URL is refused at startup", async () => {
  const dir = tempDir();
  const bot = launch(dir, { QUICKPAY_API_URL: "http://quickpay.example" });
  try {
    const stopped = await bot.exited;
    assert.equal(stopped.code, 1);
    assert.match(bot.out.stderr, /QUICKPAY_API_URL must use https/);
    assert.doesNotMatch(bot.out.stderr, /\n\s+at /);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
