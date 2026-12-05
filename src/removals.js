"use strict";

const fs = require("node:fs");

const { quarantine, writeFileDurable } = require("./storage");

const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 60 * 60_000;
const GIVE_UP_MS = 30 * 24 * 60 * 60_000;
const ORPHAN_KEEP_MS = 60 * 24 * 60 * 60_000;

const isId = (value) => typeof value === "string" && value.length > 0 && value.length <= 64;

function cleanJob(job) {
  if (!job || typeof job !== "object") return null;
  if (!isId(job.guildId) || !isId(job.userId) || !isId(job.roleId)) return null;
  const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  return {
    guildId: job.guildId,
    userId: job.userId,
    roleId: job.roleId,
    reason: typeof job.reason === "string" ? job.reason.slice(0, 40) : null,
    attempts: Math.max(0, Math.floor(number(job.attempts, 0))),
    since: number(job.since, Date.now()),
    nextAt: number(job.nextAt, 0),
  };
}

function readState(file) {
  const empty = { jobs: Object.create(null), orphans: Object.create(null) };
  if (!file) return empty;
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") console.error(`role removal queue at ${file} could not be read:`, error?.message || error);
    return empty;
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {}
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    let moved = null;
    try {
      moved = quarantine(file);
    } catch (error) {
      console.error(`could not move the damaged role removal queue at ${file} aside:`, error?.message || error);
    }
    console.error(
      `role removal queue at ${file} was damaged${moved ? ` and was moved to ${moved}` : ""}. Queued dispute role removals in it are not retried; check the dashboard for disputed sales.`
    );
    return empty;
  }
  const jobs = Object.create(null);
  for (const [saleId, job] of Object.entries(parsed.jobs ?? {})) {
    const clean = cleanJob(job);
    if (clean) jobs[saleId] = clean;
  }
  const orphans = Object.create(null);
  for (const [saleId, at] of Object.entries(parsed.orphans ?? {})) {
    if (Number.isFinite(Number(at)) && Date.now() - Number(at) < ORPHAN_KEEP_MS) orphans[saleId] = Number(at);
  }
  return { jobs, orphans };
}

function createRemovalQueue(file = null) {
  const state = readState(file);
  let dirty = false;

  function save() {
    if (!file) return true;
    try {
      writeFileDurable(file, JSON.stringify(state));
      dirty = false;
      return true;
    } catch (error) {
      dirty = true;
      console.error("could not save the role removal queue:", error?.message || error);
      return false;
    }
  }

  if (file && !fs.existsSync(file) && save()) console.log(`created ${file} with an empty role removal queue`);

  return {
    has(saleId) {
      return Object.hasOwn(state.jobs, saleId);
    },
    get(saleId) {
      return state.jobs[saleId] ?? null;
    },
    list() {
      return Object.entries(state.jobs);
    },
    due(now = Date.now()) {
      return Object.entries(state.jobs).filter(([, job]) => job.nextAt <= now);
    },
    add(saleId, { guildId, userId, roleId, reason = null }, now = Date.now()) {
      const previous = state.jobs[saleId];
      state.jobs[saleId] = cleanJob({
        guildId,
        userId,
        roleId,
        reason,
        attempts: previous?.attempts ?? 0,
        since: previous?.since ?? now,
        nextAt: now,
      });
      return save();
    },
    failed(saleId, now = Date.now()) {
      const job = state.jobs[saleId];
      if (!job) return null;
      job.attempts += 1;
      const delay = Math.min(RETRY_MIN_MS * 2 ** Math.min(job.attempts - 1, 20), RETRY_MAX_MS);
      job.nextAt = now + delay;
      save();
      return { delay, expired: now - job.since >= GIVE_UP_MS };
    },
    done(saleId) {
      if (!Object.hasOwn(state.jobs, saleId)) return;
      delete state.jobs[saleId];
      save();
    },
    release(guildId) {
      let changed = false;
      for (const job of Object.values(state.jobs)) {
        if (job.guildId === guildId && job.nextAt > 0) {
          job.nextAt = 0;
          changed = true;
        }
      }
      if (changed) save();
    },
    orphanedSince(saleId, now = Date.now()) {
      if (!Object.hasOwn(state.orphans, saleId)) {
        state.orphans[saleId] = now;
        save();
      }
      return state.orphans[saleId];
    },
    adopted(saleId) {
      if (!Object.hasOwn(state.orphans, saleId)) return;
      delete state.orphans[saleId];
      save();
    },
    flush() {
      return dirty ? save() : true;
    },
  };
}

module.exports = { GIVE_UP_MS, RETRY_MAX_MS, RETRY_MIN_MS, createRemovalQueue };
