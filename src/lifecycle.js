"use strict";

const { describeError } = require("./safety");

const STEP_TIMEOUT_MS = 2_000;

function withTimeout(work, ms) {
  let timer;
  return Promise.race([
    Promise.resolve()
      .then(work)
      .then(
        () => true,
        (error) => {
          console.error("shutdown step failed:", describeError(error));
          return true;
        }
      ),
    new Promise((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

function createLifecycle({ timeoutMs = 7_000, stepTimeoutMs = STEP_TIMEOUT_MS, exit = (code) => process.exit(code) } = {}) {
  const inflight = new Set();
  const stopSteps = [];
  const finalSteps = [];
  let exitCode = 0;
  let stopping = null;

  function track(promise) {
    const tracked = Promise.resolve(promise).catch(() => {});
    inflight.add(tracked);
    tracked.finally(() => inflight.delete(tracked));
    return promise;
  }

  async function settle() {
    while (inflight.size) await Promise.allSettled([...inflight]);
  }

  async function run(steps) {
    for (const { name, fn } of steps) {
      if (!(await withTimeout(fn, stepTimeoutMs))) console.warn(`shutdown step "${name}" timed out`);
    }
  }

  function shutdown(code = 0, reason = "requested") {
    exitCode = Math.max(exitCode, code);
    if (stopping) {
      console.warn(`already shutting down, ignoring ${reason}`);
      return stopping;
    }
    console.log(`shutting down (${reason})`);
    stopping = (async () => {
      await run(stopSteps);
      if (!(await withTimeout(settle, timeoutMs))) {
        console.warn(`gave up waiting for ${inflight.size} task(s) after ${timeoutMs}ms`);
      }
      await run(finalSteps);
      console.log(`stopped, exit code ${exitCode}`);
      exit(exitCode);
    })();
    return stopping;
  }

  function installSignalHandlers(proc = process) {
    proc.on("SIGTERM", () => shutdown(0, "SIGTERM"));
    proc.on("SIGINT", () => shutdown(0, "SIGINT"));
    proc.on("unhandledRejection", (reason) => {
      console.error("unhandled rejection:", describeError(reason));
    });
    proc.on("uncaughtException", (error) => {
      console.error("uncaught exception:", describeError(error));
      shutdown(1, "uncaught exception");
    });
  }

  return {
    track,
    onStop(name, fn) {
      stopSteps.push({ name, fn });
    },
    onFinal(name, fn) {
      finalSteps.push({ name, fn });
    },
    shutdown,
    installSignalHandlers,
    get stopping() {
      return stopping !== null;
    },
    get inflight() {
      return inflight.size;
    },
  };
}

module.exports = { createLifecycle };
