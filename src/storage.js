"use strict";

const fs = require("node:fs");
const path = require("node:path");

const UNSUPPORTED_DIR_SYNC = new Set(["EISDIR", "EINVAL", "EPERM", "EACCES", "EBADF", "ENOTSUP"]);

function syncDir(dir) {
  let fd = null;
  try {
    fd = fs.openSync(dir, "r");
    fs.fsyncSync(fd);
  } catch (error) {
    if (!UNSUPPORTED_DIR_SYNC.has(error?.code)) {
      console.warn(`could not flush directory ${dir}:`, error?.message || error);
    }
  } finally {
    if (fd !== null) fs.closeSync(fd);
  }
}

function writeFileDurable(file, text) {
  const dir = path.dirname(file);
  fs.mkdirSync(dir, { recursive: true });
  const temp = `${file}.${process.pid}.tmp`;
  let fd = null;
  try {
    fd = fs.openSync(temp, "w", 0o600);
    fs.writeFileSync(fd, text);
    fs.fsyncSync(fd);
    fs.closeSync(fd);
    fd = null;
    fs.renameSync(temp, file);
  } catch (error) {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {}
    }
    try {
      fs.rmSync(temp, { force: true });
    } catch {}
    throw error;
  }
  syncDir(dir);
}

function stamp(now = new Date()) {
  return now.toISOString().replace(/[:.]/g, "-");
}

function quarantine(file) {
  const target = `${file}.corrupt-${stamp()}`;
  fs.renameSync(file, target);
  syncDir(path.dirname(file));
  return target;
}

module.exports = { quarantine, syncDir, writeFileDurable };
