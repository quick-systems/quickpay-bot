"use strict";

const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "..");
const REQUIRED = ["DISCORD_TOKEN", "BOT_SECRET", "QUICKPAY_API_URL"];
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

class ConfigError extends Error {
  constructor(message) {
    super(message);
    this.name = "ConfigError";
  }
}

function text(env, name) {
  const value = env[name];
  return typeof value === "string" ? value.trim() : "";
}

function resolveIn(base, value) {
  return path.isAbsolute(value) ? path.normalize(value) : path.resolve(base, value);
}

function statePaths(env = process.env) {
  const dataDir = resolveIn(ROOT, text(env, "DATA_DIR") || "data");
  return {
    dataDir,
    grantFile: resolveIn(dataDir, text(env, "BOT_STATE_FILE") || "grants.json"),
    noticeFile: resolveIn(dataDir, text(env, "BOT_NOTICE_FILE") || "notices.json"),
    removalFile: path.join(dataDir, "removals.json"),
    lockFile: path.join(dataDir, "bot.lock"),
  };
}

function checkApiUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new ConfigError("QUICKPAY_API_URL is not a valid URL. Use the base URL of the quickpay app, for example https://quickpay.example.");
  }
  const local = LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) {
    throw new ConfigError("QUICKPAY_API_URL must use https. Plain http is only allowed for localhost.");
  }
  if (url.username || url.password) {
    throw new ConfigError("QUICKPAY_API_URL must not contain a user name or password.");
  }
  return value.replace(/\/+$/, "");
}

function whole(env, name, { min, max, fallback }) {
  const raw = text(env, name);
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new ConfigError(`${name} must be a whole number from ${min} to ${max}.`);
  }
  return value;
}

function loadConfig(env = process.env) {
  const missing = REQUIRED.filter((name) => !text(env, name));
  if (missing.length) {
    const plural = missing.length > 1;
    throw new ConfigError(
      `Missing required environment variable${plural ? "s" : ""}: ${missing.join(", ")}. Set ${plural ? "them" : "it"} in .env next to package.json or in the host's environment settings.`
    );
  }
  const healthPort = whole(env, "HEALTH_PORT", { min: 1, max: 65535, fallback: null });
  return {
    token: env.DISCORD_TOKEN,
    secret: env.BOT_SECRET,
    apiUrl: checkApiUrl(text(env, "QUICKPAY_API_URL")),
    ...statePaths(env),
    healthPort,
    healthHost: text(env, "HEALTH_HOST") || "0.0.0.0",
    shutdownTimeoutMs: whole(env, "SHUTDOWN_TIMEOUT_MS", { min: 1000, max: 600_000, fallback: 7000 }),
  };
}

function misplacedState(config, env = process.env, cwd = process.cwd()) {
  const problems = [];
  for (const [name, fallback, resolved] of [
    ["BOT_STATE_FILE", "grants.json", config.grantFile],
    ["BOT_NOTICE_FILE", "notices.json", config.noticeFile],
  ]) {
    const given = text(env, name);
    const legacy = given ? path.resolve(cwd, given) : path.resolve(cwd, "data", fallback);
    if (legacy === resolved || fs.existsSync(resolved) || !fs.existsSync(legacy)) continue;
    problems.push(
      `${name}: state was found at ${legacy}, but this version reads ${resolved}. Stop here, move the file to ${resolved} (or set ${name} to an absolute path), then start again.`
    );
  }
  return problems;
}

module.exports = { ConfigError, ROOT, checkApiUrl, loadConfig, misplacedState, statePaths };
