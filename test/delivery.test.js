"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { createDeliveryLoop } = require("../src/delivery");
const { createGrantMemory } = require("../src/grants");
const { createNoticeLog } = require("../src/notices");
const { createOutbox } = require("../src/outbox");
const { createRemovalQueue } = require("../src/removals");

const GUILD = "100000000000000001";
const BUYER = "200000000000000001";
const ROLE = "300000000000000001";

function quiet() {
  const saved = [console.error, console.warn];
  console.error = () => {};
  console.warn = () => {};
  return () => {
    [console.error, console.warn] = saved;
  };
}

function world({ holds = false, dmCode = null } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-loop-"));
  const held = new Set(holds ? [ROLE] : []);
  const removed = [];
  const added = [];
  const dms = [];
  const calls = [];
  const replies = new Map();
  const hooks = {};
  let listing = { deliveries: [], revocations: [], notices: [] };

  const role = { id: ROLE, position: 1, managed: false, permissions: { bitfield: 0n } };
  const member = {
    roles: {
      cache: { has: (id) => held.has(id) },
      add: async (r) => {
        if (hooks.add) await hooks.add(r);
        added.push(r.id);
        held.add(r.id);
      },
      remove: async (r) => {
        if (hooks.remove) await hooks.remove(r);
        removed.push(r.id);
        held.delete(r.id);
      },
    },
  };
  const guild = {
    id: GUILD,
    name: "Cool Server",
    channels: { cache: new Map() },
    roles: { cache: new Map([[ROLE, role]]), fetch: async () => null },
    members: {
      me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } },
      fetch: async () => member,
    },
  };
  const client = {
    guilds: { fetch: async () => (hooks.guild ? hooks.guild() : guild) },
    users: {
      fetch: async (id) => ({
        send: async (payload) => {
          if (hooks.dm) await hooks.dm(payload);
          if (dmCode) throw Object.assign(new Error("Cannot send messages to this user"), { code: dmCode });
          dms.push({ id, payload });
        },
      }),
    },
  };

  const api = async (route, { method = "GET", body } = {}) => {
    calls.push({ route, method, body });
    if (route === "/api/bot/deliveries") return { error: false, checkouts: [], ...listing };
    const queue = replies.get(route);
    if (queue?.length) return queue.shift();
    return { error: false };
  };

  const grantFile = path.join(dir, "grants.json");
  const noticeFile = path.join(dir, "notices.json");
  const removalFile = path.join(dir, "removals.json");
  const outboxFile = path.join(dir, "messages.json");
  const build = () => {
    const grantMemory = createGrantMemory(grantFile);
    const noticeLog = createNoticeLog(noticeFile);
    const removalQueue = createRemovalQueue(removalFile);
    const outbox = createOutbox(outboxFile);
    return { grantMemory, noticeLog, removalQueue, outbox, loop: createDeliveryLoop({ client, api, grantMemory, noticeLog, removalQueue, outbox }) };
  };
  let current = build();

  return {
    held,
    added,
    removed,
    dms,
    calls,
    get memory() {
      return current.grantMemory;
    },
    get queue() {
      return current.removalQueue;
    },
    get loop() {
      return current.loop;
    },
    get outbox() {
      return current.outbox;
    },
    removalFile,
    outboxFile,
    list(next) {
      listing = { deliveries: [], revocations: [], notices: [], ...next };
    },
    reply(route, ...responses) {
      replies.set(route, [...(replies.get(route) ?? []), ...responses]);
    },
    posted(route) {
      return calls.filter((call) => call.route === route).map((call) => call.body);
    },
    hooks,
    get pending() {
      return current.loop.pendingInteractions;
    },
    grantFile,
    tick: () => current.loop.tick(),
    release: () => current.loop.releaseRetries(GUILD),
    remember: (interaction, payLinkId) => current.loop.rememberCheckout(interaction, payLinkId),
    restart() {
      current = build();
    },
    close: () => fs.rmSync(dir, { recursive: true, force: true }),
  };
}

const delivery = (sale, extra = {}) => ({
  sale_id: sale,
  guild_id: GUILD,
  discord_user_id: BUYER,
  grant_role_id: ROLE,
  delivery_message: null,
  delivery_code: null,
  product: "VIP",
  ...extra,
});

const revocation = (sale, extra = {}) => ({
  sale_id: sale,
  guild_id: GUILD,
  discord_user_id: BUYER,
  role_id: ROLE,
  product: "VIP",
  refunded: false,
  dispute_lost: false,
  delivered: true,
  ...extra,
});

test("a role another quickpay sale just granted is never reported as held before", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" }, { error: false });
    w.list({ deliveries: [delivery("sale_a"), delivery("sale_b")] });
    await w.tick();
    const completes = w.posted("/api/bot/deliveries/complete");
    assert.deepEqual(
      completes.map((body) => [body.sale_id, body.role_already_held]),
      [
        ["sale_a", false],
        ["sale_b", false],
      ]
    );
    assert.deepEqual(w.added, [ROLE]);
  } finally {
    restore();
    w.close();
  }
});

test("a role the buyer held before any quickpay grant is reported as held", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    w.list({ deliveries: [delivery("sale_a")] });
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete")[0].role_already_held, true);
    assert.deepEqual(w.added, []);
  } finally {
    restore();
    w.close();
  }
});

for (const delivered of [false, true]) {
  test(`a refunded reply keeps the grant so a delivered:${delivered} revocation removes the role`, async () => {
    const restore = quiet();
    const w = world();
    try {
      w.reply("/api/bot/deliveries/complete", { error: false, refunded: true, role_expires_at: null });
      w.list({ deliveries: [delivery("sale_r")] });
      await w.tick();
      assert.deepEqual(w.added, [ROLE]);
      assert.equal(w.dms.length, 0);
      assert.equal(w.memory.get("sale_r"), false);

      w.restart();
      assert.equal(w.memory.get("sale_r"), false);

      w.list({ revocations: [revocation("sale_r", { refunded: true, delivered })] });
      await w.tick();
      assert.deepEqual(w.removed, [ROLE]);
      assert.equal(w.held.has(ROLE), false);
      assert.deepEqual(w.posted("/api/bot/revocations/complete"), [{ sale_id: "sale_r" }]);
      assert.equal(w.memory.get("sale_r"), undefined);
    } finally {
      restore();
      w.close();
    }
  });
}

test("a refunded reply for a role the buyer already held forgets the grant and removes nothing", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    w.reply("/api/bot/deliveries/complete", { error: false, refunded: true, role_expires_at: null });
    w.list({ deliveries: [delivery("sale_h")] });
    await w.tick();
    assert.equal(w.memory.get("sale_h"), undefined);
    w.list({ revocations: [revocation("sale_h", { refunded: true, delivered: false })] });
    await w.tick();
    assert.deepEqual(w.removed, []);
    assert.equal(w.held.has(ROLE), true);
  } finally {
    restore();
    w.close();
  }
});

test("a redelivered completed sale reuses the stored grant instead of the role it already gave", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.list({ deliveries: [delivery("sale_c")] });
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete")[0].role_already_held, false);
    assert.equal(w.memory.get("sale_c"), undefined);

    w.list({ deliveries: [delivery("sale_c", { role_granted: true })] });
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete")[1].role_already_held, false);

    w.list({ revocations: [revocation("sale_c", { refunded: true })] });
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
  } finally {
    restore();
    w.close();
  }
});

test("a delivered revocation removes the role even if stale local state says it was held", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    assert.equal(w.memory.remember("sale_s", true, { guildId: GUILD, userId: BUYER, roleId: ROLE }), true);
    w.list({ revocations: [revocation("sale_s", { refunded: true })] });
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.memory.get("sale_s"), undefined);
  } finally {
    restore();
    w.close();
  }
});

test("a role ended by a lost dispute gets its own DM wording", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    w.list({ revocations: [revocation("sale_d", { dispute_lost: true })] });
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
    const text = JSON.stringify(w.dms[0].payload.components[0].toJSON());
    assert.match(text, /reversed after a dispute with your bank/);
    assert.doesNotMatch(text, /has ended/);
  } finally {
    restore();
    w.close();
  }
});

test("the buyer's receipt and invoice links go only into their DM and their own confirmation", async () => {
  const restore = quiet();
  const w = world();
  const receipt = "https://pay.stripe.com/receipts/payment/abc_DEF?s=ap";
  const invoice = "https://pay.stripe.com/invoice/acct_1/test_x/pdf?s=ap";
  const edits = [];
  try {
    w.pending.set("pl_r", { interaction: { editReply: async (payload) => edits.push(payload) }, at: Date.now() });
    w.reply("/api/bot/deliveries/documents?sale_id=sale_r", { error: false, receipt_url: receipt, invoice_pdf: invoice });
    w.list({ deliveries: [delivery("sale_r", { pay_link_id: "pl_r" })] });
    await w.tick();
    const lookups = w.calls.filter((call) => call.route.startsWith("/api/bot/deliveries/documents"));
    assert.deepEqual(lookups.map((call) => call.method), ["GET"]);
    const dm = JSON.stringify(w.dms[0].payload.components[0].toJSON());
    assert.ok(dm.includes(receipt) && dm.includes(invoice));
    assert.match(dm, /"label":"Receipt"/);
    assert.match(dm, /"label":"Invoice \(PDF\)"/);
    assert.equal(edits.length, 1);
    assert.ok(JSON.stringify(edits[0].components[0].toJSON()).includes(receipt));

    w.reply("/api/bot/deliveries/documents?sale_id=sale_n", { error: true, status: 404, message: "Not found" });
    w.list({ deliveries: [delivery("sale_n")] });
    await w.tick();
    const plain = JSON.stringify(w.dms[1].payload.components[0].toJSON());
    assert.doesNotMatch(plain, /stripe\.com/, "an older quickpay without the route just means no links");
  } finally {
    restore();
    w.close();
  }
});

const DAY_MS = 24 * 60 * 60 * 1000;

for (const [label, failure, restart] of [
  ["a server error in the same process", { error: true, status: 500, message: "boom" }, false],
  ["a network error and a restart", { error: true, status: 0, message: "offline" }, true],
]) {
  test(`after ${label}, a retry that adds the role itself reports it as not held before`, async () => {
    const restore = quiet();
    const w = world({ holds: true });
    try {
      w.reply("/api/bot/deliveries/complete", failure);
      w.list({ deliveries: [delivery("sale_e")] });
      await w.tick();
      assert.equal(w.posted("/api/bot/deliveries/complete")[0].role_already_held, true);
      assert.equal(w.memory.get("sale_e"), true);

      w.held.delete(ROLE);
      if (restart) w.restart();
      await w.tick();
      assert.deepEqual(w.added, [ROLE]);
      const completes = w.posted("/api/bot/deliveries/complete");
      assert.equal(completes.length, 2);
      assert.equal(completes[1].role_already_held, false);
      assert.equal(w.memory.get("sale_e"), undefined);
    } finally {
      restore();
      w.close();
    }
  });
}

test("the role add is recorded before Discord is called, so a crash right after it still reports the bot's grant", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    const saved = [];
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" });
    w.list({ deliveries: [delivery("sale_w")] });
    await w.tick();
    assert.equal(w.memory.get("sale_w"), true);
    w.held.delete(ROLE);
    w.hooks.add = () => {
      saved.push(JSON.parse(fs.readFileSync(w.grantFile, "utf8")).sale_w.alreadyHad);
      throw new Error("crash");
    };
    await w.tick();
    assert.deepEqual(saved, [false]);
    w.restart();
    assert.equal(w.memory.get("sale_w"), false);
  } finally {
    restore();
    w.close();
  }
});

test("a grant the bot made is still known after 30 days and a restart, so the re-listed sale is not reported as held", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 500, message: "boom" });
    w.list({ deliveries: [delivery("sale_o")] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);

    const state = JSON.parse(fs.readFileSync(w.grantFile, "utf8"));
    state.sale_o.at = Date.now() - 31 * DAY_MS;
    fs.writeFileSync(w.grantFile, JSON.stringify(state));
    w.restart();
    assert.equal(w.memory.get("sale_o"), false);

    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete")[1].role_already_held, false);
  } finally {
    restore();
    w.close();
  }
});

test("an undelivered revocation for a role the site knows quickpay granted removes it without local state", async () => {
  const restore = quiet();
  const w = world({ holds: true });
  try {
    w.list({ revocations: [revocation("sale_g", { delivered: false, dispute_lost: true, role_granted: true })] });
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
    assert.deepEqual(w.posted("/api/bot/revocations/complete"), [{ sale_id: "sale_g" }]);
  } finally {
    restore();
    w.close();
  }
});

test("an undelivered lost dispute removes the role the bot added even after the 30 day mark", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 500, message: "boom" });
    w.list({ deliveries: [delivery("sale_l")] });
    await w.tick();
    const state = JSON.parse(fs.readFileSync(w.grantFile, "utf8"));
    state.sale_l.at = Date.now() - 45 * DAY_MS;
    fs.writeFileSync(w.grantFile, JSON.stringify(state));
    w.restart();

    w.list({ revocations: [revocation("sale_l", { delivered: false, dispute_lost: true, role_granted: false })] });
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.memory.get("sale_l"), undefined);
  } finally {
    restore();
    w.close();
  }
});

const DISPUTED = { error: true, status: 409, held: true, reason: "disputed", keep_role: false, message: "held" };

test("a dispute hold from completion sends no code, announces nothing and takes back the role the bot just added", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.pending.set("pl_1", { interaction: { editReply: async (payload) => edits.push(payload) }, at: Date.now() });
    w.reply("/api/bot/deliveries/complete", DISPUTED);
    w.list({ deliveries: [delivery("sale_h1", { delivery_code: "SECRET-CODE", pay_link_id: "pl_1" })] });
    await w.tick();
    assert.equal(w.dms.length, 0);
    assert.equal(edits.length, 0);
    assert.deepEqual(w.added, [ROLE]);
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.memory.get("sale_h1"), false);

    w.list({});
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 1);

    w.list({ deliveries: [delivery("sale_h1", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE, ROLE]);
    assert.equal(w.posted("/api/bot/deliveries/complete")[1].role_already_held, false);
    assert.equal(w.dms.length, 1);
    assert.match(JSON.stringify(w.dms[0].payload.components[0].toJSON()), /SECRET-CODE/);
  } finally {
    restore();
    w.close();
  }
});

test("a retried completion that comes back held after a timeout never sends the cached code", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" }, { ...DISPUTED, reason: "dispute_lost" });
    w.list({ deliveries: [delivery("sale_h2", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    w.list({});
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 2);
    assert.equal(w.dms.length, 0);
    assert.deepEqual(w.removed, [ROLE]);
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 2);
  } finally {
    restore();
    w.close();
  }
});

test("a dispute hold keeps a role the buyer held before, or one another quickpay sale still covers", async () => {
  for (const [holds, reply] of [
    [true, DISPUTED],
    [false, { ...DISPUTED, keep_role: true }],
    [false, { ...DISPUTED, reason: "code" }],
  ]) {
    const restore = quiet();
    const w = world({ holds });
    try {
      w.reply("/api/bot/deliveries/complete", reply);
      w.list({ deliveries: [delivery("sale_k", { delivery_code: "SECRET-CODE" })] });
      await w.tick();
      assert.deepEqual(w.removed, []);
      assert.equal(w.held.has(ROLE), true);
      assert.equal(w.dms.length, 0);
    } finally {
      restore();
      w.close();
    }
  }
});

test("a held reply for a sale the site already delivered sends nothing and clears local state", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: false, held: true, reason: "disputed", role_expires_at: null });
    w.list({ deliveries: [delivery("sale_h3", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    assert.equal(w.dms.length, 0);
    assert.deepEqual(w.removed, []);
    assert.equal(w.memory.get("sale_h3"), undefined);
  } finally {
    restore();
    w.close();
  }
});

const panelText = (payload) => JSON.stringify(payload.components[0].toJSON());

test("after a restart, a dispute hold still takes back the role the bot added for that sale", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" });
    w.list({ deliveries: [delivery("sale_hr", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);

    w.restart();
    w.reply("/api/bot/deliveries/complete", DISPUTED);
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.dms.length, 0);
    assert.equal(w.memory.get("sale_hr"), false);
    assert.equal(w.memory.added("sale_hr"), true);
  } finally {
    restore();
    w.close();
  }
});

test("a completion that keeps failing with a server error is retried, so a dispute opened meanwhile still takes back the role", async () => {
  const restore = quiet();
  const w = world();
  try {
    const boom = { error: true, status: 500, message: "boom" };
    w.reply("/api/bot/deliveries/complete", boom, boom, DISPUTED);
    w.list({ deliveries: [delivery("sale_5x", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);

    w.list({});
    await w.tick();
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 3);
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.dms.length, 0);

    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 3);
  } finally {
    restore();
    w.close();
  }
});

test("a completion rejected as unknown while unlisted is dropped and not retried", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" }, { error: true, status: 404, message: "Unknown sale" });
    w.list({ deliveries: [delivery("sale_404")] });
    await w.tick();
    w.list({});
    await w.tick();
    await w.tick();
    assert.equal(w.posted("/api/bot/deliveries/complete").length, 2);
    assert.equal(w.dms.length, 0);
  } finally {
    restore();
    w.close();
  }
});

for (const restart of [false, true]) {
  test(`a dispute hold ${restart ? "after a restart " : ""}keeps a role staff gave by hand after Discord refused the bot's add`, async () => {
    const restore = quiet();
    const w = world();
    try {
      w.hooks.add = async () => {
        throw Object.assign(new Error("Missing Permissions"), { code: 50013 });
      };
      w.list({ deliveries: [delivery("sale_rf")] });
      await w.tick();
      assert.deepEqual(w.added, []);
      assert.equal(w.memory.get("sale_rf"), false);
      assert.equal(w.memory.added("sale_rf"), false);
      assert.equal(w.posted("/api/bot/deliveries/failed").length, 1);

      delete w.hooks.add;
      w.held.add(ROLE);
      if (restart) w.restart();
      else w.release();
      w.reply("/api/bot/deliveries/complete", DISPUTED);
      w.list({ deliveries: [delivery("sale_rf")] });
      await w.tick();
      assert.equal(w.posted("/api/bot/deliveries/complete").length, 1);
      assert.deepEqual(w.removed, []);
      assert.equal(w.held.has(ROLE), true);
      assert.equal(w.dms.length, 0);
    } finally {
      restore();
      w.close();
    }
  });
}

test("a dispute hold after a restart keeps a role another unconfirmed grant of the bot still covers", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" }, { error: true, status: 0, message: "offline" });
    w.list({ deliveries: [delivery("sale_ua"), delivery("sale_ub")] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);

    w.restart();
    w.list({ deliveries: [delivery("sale_ub")] });
    w.reply("/api/bot/deliveries/complete", DISPUTED);
    await w.tick();
    assert.deepEqual(w.removed, []);
    assert.equal(w.held.has(ROLE), true);
  } finally {
    restore();
    w.close();
  }
});

for (const [label, content] of [
  ["truncated", "{\"sale_t\":{\"alreadyHad\":false"],
  ["empty", ""],
]) {
  test(`${label} grant state pauses role work without acking anything, and resumes once it is restored`, async () => {
    const restore = quiet();
    const w = world();
    try {
      w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" });
      w.list({ deliveries: [delivery("sale_t")] });
      await w.tick();
      assert.deepEqual(w.added, [ROLE]);
      const good = fs.readFileSync(w.grantFile, "utf8");

      fs.writeFileSync(w.grantFile, content);
      w.restart();
      assert.ok(w.memory.problem);
      const edits = [];
      w.pending.set("pl_t", { interaction: { editReply: async (payload) => edits.push(payload) }, at: Date.now() });
      w.list({
        deliveries: [delivery("sale_n")],
        revocations: [revocation("sale_t", { refunded: true, delivered: false, role_granted: false })],
        checkouts: [{ id: "pl_t", discord_user_id: BUYER, status: "EXPIRED", product: "VIP" }],
        notices: [notice("ntc_t")],
      });
      const before = w.calls.length;
      await w.tick();
      const routes = w.calls.slice(before).map((call) => call.route);
      assert.deepEqual(routes, [
        "/api/bot/deliveries",
        "/api/bot/checkouts/announced",
        "/api/bot/notices/complete",
      ]);
      assert.equal(edits.length, 1);
      assert.deepEqual(w.added, [ROLE]);
      assert.deepEqual(w.removed, []);
      assert.equal(fs.readFileSync(w.grantFile, "utf8"), content);

      fs.writeFileSync(w.grantFile, good);
      w.restart();
      assert.equal(w.memory.problem, null);
      w.list({ revocations: [revocation("sale_t", { refunded: true, delivered: false, role_granted: false })] });
      await w.tick();
      assert.deepEqual(w.removed, [ROLE]);
      assert.deepEqual(w.posted("/api/bot/revocations/complete"), [{ sale_id: "sale_t" }]);
    } finally {
      restore();
      w.close();
    }
  });
}

test("a deleted grant file pauses role work, so an undelivered refund is not acked without removing the bot's role", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" });
    w.list({ deliveries: [delivery("sale_s3")] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);
    const good = fs.readFileSync(w.grantFile, "utf8");

    fs.rmSync(w.grantFile);
    w.restart();
    assert.match(w.memory.problem, /is missing/);
    w.list({ revocations: [revocation("sale_s3", { refunded: true, delivered: false, role_granted: false })] });
    await w.tick();
    assert.deepEqual(w.removed, []);
    assert.deepEqual(w.posted("/api/bot/revocations/complete"), []);

    fs.writeFileSync(w.grantFile, good);
    w.restart();
    await w.tick();
    assert.deepEqual(w.removed, [ROLE]);
    assert.deepEqual(w.posted("/api/bot/revocations/complete"), [{ sale_id: "sale_s3" }]);
  } finally {
    restore();
    w.close();
  }
});

test("a lingering record of a closed bot grant stops reclassifying a later independent role after 30 days", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: false, refunded: true, role_expires_at: null });
    w.list({ deliveries: [delivery("sale_ra")] });
    await w.tick();
    assert.equal(w.memory.get("sale_ra"), false);
    w.list({});
    await w.tick();

    w.held.add(ROLE);
    const state = JSON.parse(fs.readFileSync(w.grantFile, "utf8"));
    state.sale_ra.at = Date.now() - 31 * DAY_MS;
    fs.writeFileSync(w.grantFile, JSON.stringify(state));
    w.restart();

    w.list({ deliveries: [delivery("sale_rc")] });
    await w.tick();
    const completes = w.posted("/api/bot/deliveries/complete");
    assert.deepEqual(completes.at(-1), { sale_id: "sale_rc", role_already_held: true });
    assert.equal(w.memory.get("sale_ra"), false);
  } finally {
    restore();
    w.close();
  }
});

test("a canceled checkout that is paid afterwards still flips the message to payment complete", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.pending.set("pl_c", { interaction: { editReply: async (payload) => edits.push(payload) }, at: Date.now() });
    w.list({ checkouts: [{ id: "pl_c", discord_user_id: BUYER, status: "CANCELED", product: "VIP" }] });
    await w.tick();
    assert.equal(edits.length, 1);
    assert.match(panelText(edits[0]), /Payment canceled/);
    assert.equal(w.pending.has("pl_c"), true);
    assert.deepEqual(w.posted("/api/bot/checkouts/announced"), [{ pay_link_id: "pl_c" }]);

    w.list({ deliveries: [delivery("sale_pc", { pay_link_id: "pl_c" })] });
    await w.tick();
    assert.equal(edits.length, 2);
    assert.match(panelText(edits[1]), /Payment complete/);
    assert.equal(w.pending.has("pl_c"), false);
  } finally {
    restore();
    w.close();
  }
});

test("an expired checkout drops its message so a later delivery cannot edit it", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.pending.set("pl_x", { interaction: { editReply: async (payload) => edits.push(payload) }, at: Date.now() });
    w.list({ checkouts: [{ id: "pl_x", discord_user_id: BUYER, status: "EXPIRED", product: "VIP" }] });
    await w.tick();
    assert.equal(edits.length, 1);
    assert.match(panelText(edits[0]), /Payment link expired/);
    assert.equal(w.pending.has("pl_x"), false);
  } finally {
    restore();
    w.close();
  }
});

const buyMessage = (edits, id = "msg_1") => ({
  user: { id: BUYER },
  guildId: GUILD,
  message: { id },
  editReply: async (payload) => edits.push(payload),
});

test("without a pay_link_id from the site, a canceled checkout and its later payment still update the buyer's message", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.remember(buyMessage(edits), null);
    assert.deepEqual([...w.pending.keys()], [`user:${BUYER}`]);

    w.list({ checkouts: [{ id: "pl_old", discord_user_id: BUYER, status: "CANCELED", product: "VIP" }] });
    await w.tick();
    assert.equal(edits.length, 1);
    assert.match(panelText(edits[0]), /Payment canceled/);
    assert.equal(w.pending.size, 1);
    assert.deepEqual(w.posted("/api/bot/checkouts/announced"), [{ pay_link_id: "pl_old" }]);

    w.list({ deliveries: [delivery("sale_old")] });
    await w.tick();
    assert.equal(edits.length, 2);
    assert.match(panelText(edits[1]), /Payment complete/);
    assert.equal(w.pending.size, 0);
  } finally {
    restore();
    w.close();
  }
});

test("without a pay_link_id from the site, an expired checkout drops the buyer's message", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.remember(buyMessage(edits), null);
    w.list({ checkouts: [{ id: "pl_old", discord_user_id: BUYER, status: "EXPIRED", product: "VIP" }] });
    await w.tick();
    assert.equal(edits.length, 1);
    assert.match(panelText(edits[0]), /Payment link expired/);
    assert.equal(w.pending.size, 0);
  } finally {
    restore();
    w.close();
  }
});

test("a message kept by buyer is not changed by that buyer's sale in another server", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.remember(buyMessage(edits), null);
    w.list({ deliveries: [delivery("sale_other", { guild_id: "100000000000000002", grant_role_id: null })] });
    await w.tick();
    assert.equal(edits.length, 0);
    assert.equal(w.pending.size, 1);
  } finally {
    restore();
    w.close();
  }
});

test("a message kept by pay link is only changed by that pay link, and a new link replaces the old message entry", async () => {
  const restore = quiet();
  const w = world();
  try {
    const edits = [];
    w.remember(buyMessage(edits), "pl_a");
    w.remember(buyMessage(edits), "pl_b");
    assert.deepEqual([...w.pending.keys()], ["pl_b"]);

    w.list({
      deliveries: [delivery("sale_a", { pay_link_id: "pl_a", grant_role_id: null })],
      checkouts: [{ id: "pl_a", discord_user_id: BUYER, status: "EXPIRED", product: "VIP" }],
    });
    await w.tick();
    assert.equal(edits.length, 0);
    assert.equal(w.pending.has("pl_b"), true);

    w.list({ deliveries: [delivery("sale_b", { pay_link_id: "pl_b", grant_role_id: null })] });
    await w.tick();
    assert.equal(edits.length, 1);
    assert.match(panelText(edits[0]), /Payment complete/);
    assert.equal(w.pending.size, 0);
  } finally {
    restore();
    w.close();
  }
});

const notice = (id, extra = {}) => ({
  id,
  discord_user_id: BUYER,
  kind: "payouts_moved",
  title: "Payouts moved",
  body: "New sales in <@&1> **Cool** are paid to another account.",
  ...extra,
});

test("notices are sent as plain text without mentions and acknowledged once", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.list({ notices: [notice("ntc_1")] });
    await w.tick();
    assert.equal(w.dms.length, 1);
    assert.deepEqual(w.dms[0].payload.allowedMentions, { parse: [] });
    const text = JSON.stringify(w.dms[0].payload.components[0].toJSON());
    assert.match(text, /\\\\<\\\\@&1\\\\>/);
    assert.match(text, /\\\\\*\\\\\*Cool\\\\\*\\\\\*/);
    assert.deepEqual(w.posted("/api/bot/notices/complete"), [{ notice_id: "ntc_1" }]);
  } finally {
    restore();
    w.close();
  }
});

test("a notice that cannot be sent is reported as failed and backed off", async () => {
  const restore = quiet();
  const w = world({ dmCode: 50007 });
  try {
    w.list({ notices: [notice("ntc_2")] });
    await w.tick();
    await w.tick();
    const reports = w.posted("/api/bot/notices/complete");
    assert.equal(reports.length, 1);
    assert.equal(reports[0].notice_id, "ntc_2");
    assert.equal(typeof reports[0].failed, "string");
    assert.equal(w.dms.length, 0);
  } finally {
    restore();
    w.close();
  }
});

test("a sent notice whose ack failed is only acknowledged after a restart, never sent twice", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/notices/complete", { error: true, status: 0, message: "offline" });
    w.list({ notices: [notice("ntc_3")] });
    await w.tick();
    assert.equal(w.dms.length, 1);

    w.restart();
    await w.tick();
    assert.equal(w.dms.length, 1);
    assert.deepEqual(w.posted("/api/bot/notices/complete"), [{ notice_id: "ntc_3" }, { notice_id: "ntc_3" }]);

    w.restart();
    w.list({ notices: [] });
    await w.tick();
    assert.equal(w.dms.length, 1);
  } finally {
    restore();
    w.close();
  }
});

test("malformed notices are ignored", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.list({ notices: [null, { id: 5, discord_user_id: BUYER }, { id: "ntc_4" }] });
    await w.tick();
    assert.equal(w.dms.length, 0);
    assert.deepEqual(w.posted("/api/bot/notices/complete"), []);
  } finally {
    restore();
    w.close();
  }
});

function later(ms) {
  const real = Date.now;
  Date.now = () => real() + ms;
  return () => {
    Date.now = real;
  };
}

const discordError = (code) => Object.assign(new Error(`Discord error ${code}`), { code });

test("a dispute role removal that fails is saved and retried with backoff, also after a restart", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.hooks.remove = async () => {
      throw Object.assign(new Error("Internal Server Error"), { status: 500 });
    };
    w.reply("/api/bot/deliveries/complete", DISPUTED);
    w.list({ deliveries: [delivery("sale_q1", { delivery_code: "SECRET-CODE" })] });
    await w.tick();
    assert.deepEqual(w.added, [ROLE]);
    assert.deepEqual(w.removed, []);
    assert.equal(w.held.has(ROLE), true);
    assert.equal(w.queue.has("sale_q1"), true);
    assert.equal(JSON.parse(fs.readFileSync(w.removalFile, "utf8")).jobs.sale_q1.attempts, 1);

    w.list({});
    await w.tick();
    assert.deepEqual(w.removed, []);

    w.hooks.remove = null;
    w.restart();
    assert.equal(w.queue.has("sale_q1"), true);
    const back = later(2 * 60_000);
    try {
      await w.tick();
    } finally {
      back();
    }
    assert.deepEqual(w.removed, [ROLE]);
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.queue.has("sale_q1"), false);
    assert.deepEqual(JSON.parse(fs.readFileSync(w.removalFile, "utf8")).jobs, {});
    assert.equal(w.dms.length, 0);
  } finally {
    restore();
    w.close();
  }
});

test("a queued dispute role removal gives up when the buyer or the bot left the server", async () => {
  for (const gone of ["member", "guild"]) {
    const restore = quiet();
    const w = world();
    try {
      w.hooks.remove = async () => {
        throw Object.assign(new Error("Service Unavailable"), { status: 503 });
      };
      w.reply("/api/bot/deliveries/complete", DISPUTED);
      w.list({ deliveries: [delivery("sale_q2")] });
      await w.tick();
      assert.equal(w.queue.has("sale_q2"), true);

      w.list({});
      if (gone === "member") w.hooks.remove = async () => Promise.reject(discordError(10007));
      else w.hooks.guild = async () => Promise.reject(discordError(10004));
      const back = later(2 * 60_000);
      try {
        await w.tick();
      } finally {
        back();
      }
      assert.equal(w.queue.has("sale_q2"), false, gone);
      assert.deepEqual(w.removed, []);
    } finally {
      restore();
      w.close();
    }
  }
});

test("a queued dispute role removal is dropped when the sale is listed for delivery again", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.hooks.remove = async () => {
      throw Object.assign(new Error("Internal Server Error"), { status: 500 });
    };
    w.reply("/api/bot/deliveries/complete", DISPUTED);
    w.list({ deliveries: [delivery("sale_q3", { delivery_code: "WON-CODE" })] });
    await w.tick();
    assert.equal(w.queue.has("sale_q3"), true);

    w.hooks.remove = null;
    const back = later(2 * 60_000);
    try {
      await w.tick();
    } finally {
      back();
    }
    assert.equal(w.queue.has("sale_q3"), false);
    assert.deepEqual(w.removed, []);
    assert.equal(w.held.has(ROLE), true);
    assert.equal(w.dms.length, 1);
  } finally {
    restore();
    w.close();
  }
});

test("a revocation for a server the bot left is reported failed for a week, then given up, across a restart", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.hooks.guild = async () => Promise.reject(discordError(10004));
    w.list({ revocations: [revocation("sale_o1", { delivered: true })] });
    await w.tick();
    assert.equal(typeof w.posted("/api/bot/revocations/complete")[0].failed, "string");

    w.restart();
    await w.tick();
    assert.equal(typeof w.posted("/api/bot/revocations/complete")[1].failed, "string");

    w.restart();
    const back = later(8 * 24 * 60 * 60_000);
    try {
      await w.tick();
    } finally {
      back();
    }
    assert.deepEqual(w.posted("/api/bot/revocations/complete")[2], { sale_id: "sale_o1" });
    assert.deepEqual(JSON.parse(fs.readFileSync(w.removalFile, "utf8")).orphans, {});
  } finally {
    restore();
    w.close();
  }
});

test("a damaged notice file is moved aside and a notice already sent is not sent again", async () => {
  const restore = quiet();
  const w = world();
  try {
    const dir = path.dirname(w.grantFile);
    const noticeFile = path.join(dir, "notices.json");
    fs.writeFileSync(noticeFile, `{"ntc_9":${Date.now()},"ntc_8":${Date.now()}, "ntc_7":`);
    w.restart();
    const moved = fs.readdirSync(dir).filter((name) => name.startsWith("notices.json.corrupt-"));
    assert.equal(moved.length, 1);
    assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(noticeFile, "utf8"))).sort(), ["ntc_8", "ntc_9"]);

    w.list({ notices: [notice("ntc_9")] });
    await w.tick();
    assert.equal(w.dms.length, 0);
    assert.deepEqual(w.posted("/api/bot/notices/complete"), [{ notice_id: "ntc_9" }]);
  } finally {
    restore();
    w.close();
  }
});

test("the delivery loop stops between items and reports its last successful poll", async () => {
  const restore = quiet();
  const w = world();
  try {
    assert.equal(w.loop.status().lastPollAt, null);
    await w.tick();
    assert.equal(typeof w.loop.status().lastPollAt, "number");
    await w.loop.stop();
    const before = w.calls.length;
    await w.loop.deliverPending();
    assert.equal(w.calls.length, before);
  } finally {
    restore();
    w.close();
  }
});

const PURCHASES = `/api/bot/purchases?guild_id=${GUILD}&user_id=${BUYER}`;
const purchase = (id, extra = {}) => ({
  id,
  product: "VIP",
  delivered: true,
  refunded: false,
  disputed: false,
  dispute_lost: false,
  role_removed: false,
  grants_role: true,
  role_expires_at: null,
  code: "SECRET-CODE",
  message: null,
  ...extra,
});

// Runs `body` with the clock moved, so a waiting message is due.
async function afterWait(ms, body) {
  const real = Date.now;
  Date.now = () => real() + ms;
  try {
    await body();
  } finally {
    Date.now = real;
  }
}

for (const restart of [false, true]) {
  test(`a delivery message Discord could not take is sent again${restart ? " after a restart" : ""}, with the code read anew`, async () => {
    const restore = quiet();
    const w = world();
    try {
      w.hooks.dm = async () => {
        throw Object.assign(new Error("Service Unavailable"), { status: 503 });
      };
      w.list({ deliveries: [delivery("sale_m", { delivery_code: "SECRET-CODE" })] });
      await w.tick();
      assert.equal(w.dms.length, 0);
      assert.equal(w.outbox.has("sale_m"), true);
      assert.doesNotMatch(fs.readFileSync(w.outboxFile, "utf8"), /SECRET/, "the code is never written to disk");

      w.hooks.dm = null;
      w.list({});
      if (restart) w.restart();
      await w.tick();
      assert.equal(w.dms.length, 0, "not before its time");
      w.reply(PURCHASES, { error: false, purchases: [purchase("sale_other"), purchase("sale_m")] });
      await afterWait(5 * 60_000, () => w.tick());
      assert.equal(w.dms.length, 1);
      assert.match(JSON.stringify(w.dms[0].payload.components[0].toJSON()), /SECRET-CODE/);
      assert.equal(w.outbox.has("sale_m"), false);
      await afterWait(10 * 60_000, () => w.tick());
      assert.equal(w.dms.length, 1, "sent once");
    } finally {
      restore();
      w.close();
    }
  });
}

test("a crash right after a sale was marked delivered still gets the buyer their message", async () => {
  const restore = quiet();
  const w = world();
  try {
    w.reply("/api/bot/deliveries/complete", { error: true, status: 0, message: "offline" });
    w.list({ deliveries: [delivery("sale_c")] });
    await w.tick();
    w.restart();
    w.list({});
    w.reply(PURCHASES, { error: false, purchases: [purchase("sale_c")] });
    await afterWait(5 * 60_000, () => w.tick());
    assert.equal(w.dms.length, 1);
  } finally {
    restore();
    w.close();
  }
});

test("a waiting message is dropped when the sale was refunded, disputed or never finished", async () => {
  const restore = quiet();
  const w = world();
  try {
    for (const extra of [{ refunded: true }, { disputed: true }, { dispute_lost: true }, { delivered: false }, { role_removed: true }]) {
      w.outbox.add("sale_x", { guildId: GUILD, userId: BUYER });
      w.reply(PURCHASES, { error: false, purchases: [purchase("sale_x", extra)] });
      await afterWait(5 * 60_000, () => w.tick());
      assert.equal(w.outbox.has("sale_x"), false, JSON.stringify(extra));
    }
    assert.equal(w.dms.length, 0);
  } finally {
    restore();
    w.close();
  }
});

test("closed DMs, refunds and silent renewals leave nothing waiting", async () => {
  const restore = quiet();
  const closed = world({ dmCode: 50007 });
  const w = world();
  try {
    closed.list({ deliveries: [delivery("sale_1")] });
    await closed.tick();
    assert.equal(closed.outbox.has("sale_1"), false);
    w.reply("/api/bot/deliveries/complete", { error: false, refunded: true });
    w.list({ deliveries: [delivery("sale_2"), delivery("sale_3", { silent: true })] });
    await w.tick();
    assert.equal(w.outbox.has("sale_2"), false);
    assert.equal(w.outbox.has("sale_3"), false);
    assert.equal(w.dms.length, 0);
  } finally {
    restore();
    closed.close();
    w.close();
  }
});
