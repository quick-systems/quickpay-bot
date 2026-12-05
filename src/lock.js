"use strict";

const crypto = require("node:crypto");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { syncDir } = require("./storage");

const STALE_MS = 2 * 60_000;
const HEARTBEAT_MS = 30_000;

class LockError extends Error {
  constructor(message) {
    super(message);
    this.name = "LockError";
  }
}

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return error?.code === "EPERM";
  }
}

function inspect(file) {
  let raw;
  let mtimeMs;
  try {
    raw = fs.readFileSync(file, "utf8");
    mtimeMs = fs.statSync(file).mtimeMs;
  } catch (error) {
    if (error?.code === "ENOENT") return null;
    throw error;
  }
  let info = null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object") info = parsed;
  } catch {}
  return { raw, info, mtimeMs };
}

function describeHolder(info) {
  if (!info) return "an unreadable lock";
  return `pid ${info.pid} on host ${info.hostname}, started ${info.startedAt}`;
}

function staleReason(found, { hostname, pid, now, staleMs }) {
  const age = now - found.mtimeMs;
  const { info } = found;
  if (info && info.hostname === hostname) {
    if (info.pid === pid) return "it was left by an earlier run that had the same pid on this host";
    if (!pidAlive(info.pid)) return `pid ${info.pid} is no longer running on this host`;
  }
  if (age > staleMs) return `its heartbeat stopped ${Math.round(age / 1000)}s ago`;
  return null;
}

function acquireLock(
  file,
  { hostname = os.hostname(), pid = process.pid, staleMs = STALE_MS, heartbeatMs = HEARTBEAT_MS, onLost = null, now = Date.now } = {}
) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const info = { pid, hostname, startedAt: new Date(now()).toISOString(), token: crypto.randomUUID() };

  for (let attempt = 0; attempt < 3; attempt++) {
    let fd;
    try {
      fd = fs.openSync(file, "wx", 0o600);
    } catch (error) {
      if (error?.code !== "EEXIST") throw error;
      const found = inspect(file);
      if (!found) continue;
      const reason = staleReason(found, { hostname, pid, now: now(), staleMs });
      if (!reason) {
        throw new LockError(
          `Another quickpay-bot instance holds ${file} (${describeHolder(found.info)}). Only one instance may run per data directory. Stop the other one first. If it is really gone, wait ${Math.round(staleMs / 1000)}s for its lock to go stale or delete the lock file.`
        );
      }
      const aside = `${file}.stale-${info.token}`;
      try {
        fs.renameSync(file, aside);
      } catch (renameError) {
        if (renameError?.code === "ENOENT") continue;
        throw renameError;
      }
      const taken = fs.readFileSync(aside, "utf8");
      if (taken !== found.raw) {
        try {
          fs.linkSync(aside, file);
        } catch {}
        fs.rmSync(aside, { force: true });
        throw new LockError(`Another quickpay-bot instance took ${file} at the same moment. Only one instance may run per data directory.`);
      }
      fs.rmSync(aside, { force: true });
      console.warn(`removed a stale lock at ${file} (${describeHolder(found.info)}): ${reason}`);
      continue;
    }
    try {
      fs.writeFileSync(fd, JSON.stringify(info));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    syncDir(dir);
    return createHandle(file, info, { heartbeatMs, onLost });
  }
  throw new LockError(`Could not take the lock at ${file}. Another instance may be starting at the same time.`);
}

function createHandle(file, info, { heartbeatMs, onLost }) {
  let released = false;
  const ours = () => {
    try {
      return JSON.parse(fs.readFileSync(file, "utf8"))?.token === info.token;
    } catch {
      return false;
    }
  };

  const heartbeat = () => {
    if (released) return;
    if (!ours()) {
      clearInterval(timer);
      if (onLost) onLost(`the lock file ${file} was removed or taken over by another instance`);
      return;
    }
    try {
      const date = new Date();
      fs.utimesSync(file, date, date);
    } catch (error) {
      console.warn(`could not refresh the lock at ${file}:`, error?.message || error);
    }
  };
  const timer = setInterval(heartbeat, heartbeatMs);
  timer.unref();

  return {
    file,
    info: { pid: info.pid, hostname: info.hostname, startedAt: info.startedAt },
    heartbeat,
    held: ours,
    release() {
      if (released) return;
      released = true;
      clearInterval(timer);
      try {
        if (ours()) fs.rmSync(file, { force: true });
        syncDir(path.dirname(file));
      } catch (error) {
        console.warn(`could not remove the lock at ${file}:`, error?.message || error);
      }
    },
  };
}

module.exports = { HEARTBEAT_MS, LockError, STALE_MS, acquireLock, pidAlive };
