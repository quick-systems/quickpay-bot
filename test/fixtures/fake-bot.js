"use strict";

const { EventEmitter } = require("node:events");
const { Events } = require("discord.js");

const { start } = require("../../src/index");

class FakeClient extends EventEmitter {
  constructor() {
    super();
    this.user = { tag: "fake-bot#0001", id: "1", setActivity() {} };
    this.application = { id: "1" };
    this.guilds = { cache: new Map(), fetch: async () => null };
    this.users = { fetch: async () => ({ send: async () => {} }) };
  }

  login() {
    setImmediate(() => {
      this.emit(Events.ShardReady, 0);
      this.emit(Events.ClientReady, this);
    });
    return Promise.resolve("ok");
  }

  async destroy() {
    process.stdout.write("fake client destroyed\n");
  }
}

const slow = Number(process.env.FAKE_POLL_DELAY_MS || 0);

async function api(route) {
  if (route === "/api/bot/deliveries") {
    if (slow) await new Promise((resolve) => setTimeout(resolve, slow));
    process.stdout.write("fake poll done\n");
    return { error: false, deliveries: [], revocations: [], notices: [], checkouts: [] };
  }
  return { error: false };
}

start({
  createClient: () => new FakeClient(),
  register: async () => {},
  apiOverride: api,
});

if (process.env.FAKE_CRASH_AFTER_MS) {
  setTimeout(() => {
    throw new Error("simulated crash");
  }, Number(process.env.FAKE_CRASH_AFTER_MS));
}
