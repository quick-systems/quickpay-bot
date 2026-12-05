"use strict";

const fs = require("node:fs");
const path = require("node:path");

const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function createNoticeLog(file = process.env.BOT_NOTICE_FILE || path.join(process.cwd(), "data", "notices.json")) {
  const fresh = (at) => Date.now() - Number(at) < MAX_AGE_MS;
  const sent = new Map();
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8"));
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
      for (const [id, at] of Object.entries(parsed)) if (fresh(at)) sent.set(id, Number(at));
    }
  } catch {
    sent.clear();
  }

  function save() {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const temp = `${file}.tmp`;
      fs.writeFileSync(temp, JSON.stringify(Object.fromEntries(sent)));
      fs.renameSync(temp, file);
      return true;
    } catch (error) {
      console.error("could not save notice state:", error?.message || error);
      return false;
    }
  }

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
  };
}

module.exports = { createNoticeLog };
