"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { ConfigError, ROOT, loadConfig, misplacedState, statePaths } = require("../src/config");

const BASE = { DISCORD_TOKEN: "token-value-123", BOT_SECRET: "secret-value-456", QUICKPAY_API_URL: "https://quickpay.example/" };

test("a missing required variable stops startup and names the variable, never a value", () => {
  for (const name of ["DISCORD_TOKEN", "BOT_SECRET", "QUICKPAY_API_URL"]) {
    const env = { ...BASE, [name]: "  " };
    assert.throws(
      () => loadConfig(env),
      (error) => {
        assert.ok(error instanceof ConfigError);
        assert.match(error.message, new RegExp(name));
        assert.ok(!error.message.includes("token-value-123"));
        assert.ok(!error.message.includes("secret-value-456"));
        return true;
      }
    );
  }
  assert.throws(() => loadConfig({}), /DISCORD_TOKEN, BOT_SECRET, QUICKPAY_API_URL/);
});

test("QUICKPAY_API_URL must be https unless it points at localhost", () => {
  assert.throws(() => loadConfig({ ...BASE, QUICKPAY_API_URL: "http://quickpay.example" }), /must use https/);
  assert.throws(() => loadConfig({ ...BASE, QUICKPAY_API_URL: "not a url" }), /not a valid URL/);
  assert.throws(() => loadConfig({ ...BASE, QUICKPAY_API_URL: "https://u:p@quickpay.example" }), /user name or password/);
  assert.equal(loadConfig(BASE).apiUrl, "https://quickpay.example");
  assert.equal(loadConfig({ ...BASE, QUICKPAY_API_URL: "http://localhost:3000" }).apiUrl, "http://localhost:3000");
  assert.equal(loadConfig({ ...BASE, QUICKPAY_API_URL: "http://127.0.0.1:3000" }).apiUrl, "http://127.0.0.1:3000");
});

test("state paths resolve from DATA_DIR under the repo root, not the working directory", () => {
  const cwd = process.cwd();
  const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "qp-cwd-"));
  try {
    process.chdir(elsewhere);
    const defaults = statePaths({});
    assert.equal(defaults.dataDir, path.join(ROOT, "data"));
    assert.equal(defaults.grantFile, path.join(ROOT, "data", "grants.json"));
    assert.equal(defaults.noticeFile, path.join(ROOT, "data", "notices.json"));
    assert.equal(defaults.removalFile, path.join(ROOT, "data", "removals.json"));
    assert.equal(defaults.lockFile, path.join(ROOT, "data", "bot.lock"));

    const relative = statePaths({ DATA_DIR: "state", BOT_STATE_FILE: "g.json" });
    assert.equal(relative.grantFile, path.join(ROOT, "state", "g.json"));

    const absolute = statePaths({ DATA_DIR: "/srv/qp", BOT_NOTICE_FILE: "/var/n.json" });
    assert.equal(absolute.grantFile, path.join("/srv/qp", "grants.json"));
    assert.equal(absolute.noticeFile, "/var/n.json");
    assert.equal(absolute.lockFile, path.join("/srv/qp", "bot.lock"));
  } finally {
    process.chdir(cwd);
    fs.rmSync(elsewhere, { recursive: true, force: true });
  }
});

test("optional numbers are validated", () => {
  assert.equal(loadConfig(BASE).healthPort, null);
  assert.equal(loadConfig({ ...BASE, HEALTH_PORT: "8080" }).healthPort, 8080);
  assert.throws(() => loadConfig({ ...BASE, HEALTH_PORT: "80a" }), /HEALTH_PORT/);
  assert.throws(() => loadConfig({ ...BASE, SHUTDOWN_TIMEOUT_MS: "5" }), /SHUTDOWN_TIMEOUT_MS/);
  assert.equal(loadConfig(BASE).shutdownTimeoutMs, 7000);
});

test("state left at the old working directory location is detected instead of silently starting empty", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-legacy-"));
  try {
    const env = { ...BASE, DATA_DIR: path.join(dir, "new") };
    const config = loadConfig(env);
    assert.deepEqual(misplacedState(config, env, dir), []);
    fs.mkdirSync(path.join(dir, "data"));
    fs.writeFileSync(path.join(dir, "data", "grants.json"), "{}");
    const problems = misplacedState(config, env, dir);
    assert.equal(problems.length, 1);
    assert.match(problems[0], /BOT_STATE_FILE/);
    fs.mkdirSync(config.dataDir, { recursive: true });
    fs.writeFileSync(config.grantFile, "{}");
    assert.deepEqual(misplacedState(config, env, dir), []);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
