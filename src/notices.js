"use strict";

const fs = require("node:fs");

const { statePaths } = require("./config");
const { quarantine, writeFileDurable } = require("./storage");

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function salvage(raw) {
  const found = new Map();
  for (const match of String(raw).matchAll(/"([^"\\]{1,200})"\s*:\s*(\d{10,16})/g)) {
    found.set(match[1], Number(match[2]));
  }
  return found;
}

function readSent(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, "utf8");
  } catch (error) {
    if (error?.code !== "ENOENT") console.error(`notice state at ${file} could not be read:`, error?.message || error);
    return { entries: new Map(), damaged: false };
  }
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) return { entries: new Map(Object.entries(parsed)), damaged: false };
  } catch {}
  const recovered = salvage(raw);
  let moved = null;
  try {
    moved = quarantine(file);
  } catch (error) {
    console.error(`could not move the damaged notice state at ${file} aside:`, error?.message || error);
  }
  console.warn(
    `notice state at ${file} was damaged${moved ? ` and was moved to ${moved}` : ""}. Recovered ${recovered.size} sent notice record(s) from it; a notice missing from them may be sent again.`
  );
  return { entries: recovered, damaged: true };
}

function createNoticeLog(file = statePaths().noticeFile) {
  const fresh = (at) => Date.now() - Number(at) < MAX_AGE_MS;
  const sent = new Map();
  const { entries, damaged } = readSent(file);
  for (const [id, at] of entries) if (fresh(at)) sent.set(id, Number(at));

  let dirty = damaged;

  function save() {
    try {
      writeFileDurable(file, JSON.stringify(Object.fromEntries(sent)));
      dirty = false;
      return true;
    } catch (error) {
      dirty = true;
      console.error("could not save notice state:", error?.message || error);
      return false;
    }
  }

  if (dirty) save();
  else if (!fs.existsSync(file) && save()) console.log(`created ${file} with an empty notice log`);

  return {
    wasSent(id) {
      return sent.has(id) && fresh(sent.get(id));
    },
    markSent(id) {
      sent.set(id, Date.now());
      return save();
    },
    forget(id) {
      if (!sent.delete(id)) return;
      save();
    },
    flush() {
      return dirty ? save() : true;
    },
  };
}

module.exports = { createNoticeLog };
