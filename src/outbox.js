"use strict";

const fs = require("node:fs");

const { quarantine, writeFileDurable } = require("./storage");

const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 30 * 60_000;
const GIVE_UP_MS = 3 * 24 * 60 * 60_000;

const isId = (value) => typeof value === "string" && value.length > 0 && value.length <= 64;

function cleanJob(job) {
  if (!job || typeof job !== "object" || !isId(job.guildId) || !isId(job.userId)) return null;
  const number = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);
  const subscription = isId(job.subscription?.id)
    ? { id: job.subscription.id, renews_at: typeof job.subscription.renews_at === "string" ? job.subscription.renews_at : null }
    : null;
  return {
    guildId: job.guildId,
    userId: job.userId,
    subscription,
    attempts: Math.max(0, Math.floor(number(job.attempts, 0))),
    since: number(job.since, Date.now()),
    nextAt: number(job.nextAt, 0),
  };
}

function readJobs(file) {
  const jobs = Object.create(null);
  if (!file) return jobs;
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") console.error(`delivery message queue at ${file} could not be read:`, error?.message || error);
    return jobs;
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
      console.error(`could not move the damaged delivery message queue at ${file} aside:`, error?.message || error);
    }
    console.error(`delivery message queue at ${file} was damaged${moved ? ` and was moved to ${moved}` : ""}. Buyers waiting in it can still use /purchases.`);
    return jobs;
  }
  for (const [saleId, job] of Object.entries(parsed)) {
    const clean = cleanJob(job);
    if (clean) jobs[saleId] = clean;
  }
  return jobs;
}

/**
 * Delivery messages that still have to reach a buyer. A sale is written here before it is marked delivered, so a crash
 * or a Discord outage in between never loses the message. Codes and seller messages are not stored: they are read
 * again from quickpay when the message is sent.
 */
function createOutbox(file = null) {
  const jobs = readJobs(file);
  let dirty = false;

  function save() {
    if (!file) return true;
    try {
      writeFileDurable(file, JSON.stringify(jobs));
      dirty = false;
      return true;
    } catch (error) {
      dirty = true;
      console.error("could not save the delivery message queue:", error?.message || error);
      return false;
    }
  }

  if (file && !fs.existsSync(file) && save()) console.log(`created ${file} with an empty delivery message queue`);

  return {
    has(saleId) {
      return Object.hasOwn(jobs, saleId);
    },
    due(now = Date.now()) {
      return Object.entries(jobs).filter(([, job]) => job.nextAt <= now);
    },
    add(saleId, { guildId, userId, subscription = null }, now = Date.now()) {
      if (Object.hasOwn(jobs, saleId)) return true;
      const job = cleanJob({ guildId, userId, subscription, since: now, nextAt: now + RETRY_MIN_MS });
      if (!job) return false;
      jobs[saleId] = job;
      return save();
    },
    /** Tries again later, or returns false when the message has waited too long and is dropped. */
    defer(saleId, now = Date.now()) {
      const job = jobs[saleId];
      if (!job) return false;
      if (now - job.since > GIVE_UP_MS) {
        delete jobs[saleId];
        save();
        return false;
      }
      job.nextAt = now + Math.min(RETRY_MIN_MS * 2 ** job.attempts, RETRY_MAX_MS);
      job.attempts += 1;
      save();
      return true;
    },
    remove(saleId) {
      if (!Object.hasOwn(jobs, saleId)) return;
      delete jobs[saleId];
      save();
    },
    flush() {
      return dirty ? save() : true;
    },
  };
}

module.exports = { createOutbox };
