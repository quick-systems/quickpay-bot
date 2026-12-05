"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

function readEntries(file, marker) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code === "ENOENT") {
      if (fs.existsSync(marker)) {
        return { entries: {}, problem: `grant state at ${file} is missing, but this bot saved it there before` };
      }
      console.warn(`no grant state at ${file}, starting empty. If this bot handed out roles before, stop it and restore that file.`);
      return { entries: {}, problem: null };
    }
    return { entries: {}, problem: `grant state at ${file} could not be read: ${error?.message || error}` };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { entries: parsed, problem: null };
  return { entries: {}, problem: `grant state at ${file} could not be parsed` };
}

function createGrantMemory(file = process.env.BOT_STATE_FILE || path.join(process.cwd(), "data", "grants.json")) {
  const marker = `${file}.used`;
  const { entries, problem } = readEntries(file, marker);
  if (problem) {
    console.error(
      `${problem}. Role deliveries and removals are paused. Restore the file and restart the bot, or remove both ${file} and ${marker} and restart to start empty.`
    );
  }

  let marked = false;
  function mark() {
    if (marked) return;
    try {
      fs.writeFileSync(marker, "");
      marked = true;
    } catch (error) {
      console.error("could not save grant state marker:", error?.message || error);
    }
  }
  if (!problem && fs.existsSync(file)) mark();

  const recent = (entry) => Date.now() - Number(entry.at) < MAX_AGE_MS;
  const kept = (entry) =>
    Boolean(entry) && typeof entry.alreadyHad === "boolean" && (entry.alreadyHad === false || recent(entry));

  for (const [saleId, entry] of Object.entries(entries)) {
    if (!kept(entry)) delete entries[saleId];
  }

  function save() {
    if (problem) return false;
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(entries));
      fs.renameSync(temp, file);
      mark();
      return true;
    } catch (error) {
      console.error("could not save grant state:", error?.message || error);
      return false;
    }
  }

  function write(saleId, alreadyHad, { guildId, userId, roleId } = {}) {
    const previous = entries[saleId];
    entries[saleId] = { alreadyHad: Boolean(alreadyHad), at: Date.now(), guildId, userId, roleId };
    if (save()) return true;
    if (previous) entries[saleId] = previous;
    else delete entries[saleId];
    return false;
  }

  return {
    problem,
    get(saleId) {
      const entry = entries[saleId];
      return kept(entry) ? entry.alreadyHad : undefined;
    },
    grantedFor(guildId, userId, roleId, exceptSaleId) {
      return Object.entries(entries).some(
        ([saleId, entry]) =>
          saleId !== exceptSaleId &&
          kept(entry) &&
          entry.alreadyHad === false &&
          recent(entry) &&
          entry.guildId === guildId &&
          entry.userId === userId &&
          entry.roleId === roleId
      );
    },
    remember(saleId, alreadyHad, owner) {
      if (kept(entries[saleId])) return true;
      return write(saleId, alreadyHad, owner);
    },
    overwrite(saleId, alreadyHad, owner) {
      return write(saleId, alreadyHad, owner);
    },
    added(saleId) {
      const entry = entries[saleId];
      return kept(entry) && entry.alreadyHad === false && entry.added === true;
    },
    markAdded(saleId) {
      const entry = entries[saleId];
      if (!kept(entry) || entry.alreadyHad !== false) return false;
      if (entry.added === true) return true;
      entry.added = true;
      if (save()) return true;
      delete entry.added;
      return false;
    },
    forget(saleId) {
      if (problem || !entries[saleId]) return;
      delete entries[saleId];
      save();
    },
  };
}

module.exports = { createGrantMemory };
