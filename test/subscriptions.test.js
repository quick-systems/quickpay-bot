"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");

const { BOT_LOCALES, tr } = require("../src/i18n");
const { renderBotMessage } = require("../src/theme");
const { fromRender } = require("../src/ui");
const { buildShop, deliveryBlocks, purchaseLine, revocationBlocks, subscriptionLine } = require("../src/format");
const { createDeliveryLoop } = require("../src/delivery");
const { createGrantMemory } = require("../src/grants");
const { createNoticeLog } = require("../src/notices");
const { createRemovalQueue } = require("../src/removals");
const { commands } = require("../src/index");

const GUILD = "100000000000000001";
const BUYER = "200000000000000001";
const ROLE = "300000000000000001";

const SUBSCRIPTION_TEXTS = [
  "{price} / month",
  "{price} / year",
  "You already have this subscription. Use /subscriptions to manage it.",
  "Discount codes do not apply to subscriptions.",
  "Subscription",
  "-# Your role stays while your subscription is active.",
  "-# Next payment on {date}.",
  "Change your payment method, see invoices or cancel.",
  "Manage subscription",
  "Subscription ended",
  "Your **{product}** subscription in **{server}** has ended, so the role was removed.",
  "-# Run /buy in the server to subscribe again.",
  "Payment did not go through",
  "The payment for your **{product}** subscription in **{server}** did not go through, so the role was removed.",
  "-# Update your payment method with /subscriptions to get it back.",
  "See and manage your subscriptions in this server",
  "Your subscriptions",
  "You have no subscriptions in this server. Use /buy to see what is on sale.",
  "Active",
  "Renews {date}",
  "Ends {date}",
  "Payment failed",
  "Ended",
  "Couldn't load your subscriptions. Try again in a moment.",
  "Run `/subscriptions` inside a server.",
  "Open Stripe",
  "-# This link works for a few minutes.",
  "Couldn't open the subscription settings. Try again in a moment.",
  "This subscription could not be found.",
  "see and manage your subscriptions",
];

const json = (container) => JSON.stringify(container.toJSON());

test("every subscription text is translated in every language and keeps its placeholders", () => {
  for (const locale of BOT_LOCALES.filter((code) => code !== "en")) {
    for (const english of SUBSCRIPTION_TEXTS) {
      const out = tr(locale, english);
      assert.notEqual(out, english, `${locale}: ${english}`);
      assert.doesNotMatch(out, /[–—]/, `${locale}: ${english}`);
      for (const placeholder of english.match(/\{\w+\}/g) ?? []) assert.ok(out.includes(placeholder), `${locale} keeps ${placeholder} in ${english}`);
    }
  }
  const command = commands.find((item) => item.name === "subscriptions");
  assert.ok(command, "/subscriptions is registered");
});

test("command descriptions are English in every Discord language", () => {
  assert.equal(commands.length, 5);
  for (const command of commands) {
    for (const entry of [command, ...(command.options ?? [])]) {
      assert.match(entry.description, /^[\x20-\x7e]{1,100}$/, entry.name);
      assert.equal(Object.keys(entry.description_localizations ?? {}).length, 0, entry.name);
    }
  }
});

test("/buy lists a subscription with its monthly and yearly price and offers both in the menu", () => {
  const shop = buildShop(
    [
      { id: "gprod_1", name: "Key", price: 5, currency: "EUR", stock: null },
      { id: "rsp_1", kind: "subscription", name: "VIP", price: 9.99, yearly_price: 99, currency: "EUR", grants_role: true, stock: null },
      { id: "rsp_2", kind: "subscription", name: "Fan", price: 3, yearly_price: null, currency: "EUR", grants_role: true, stock: null },
    ],
    { locale: "de" }
  );
  assert.match(shop.listing, /\*\*VIP\*\* · `9\.99 EUR \/ Monat · 99\.00 EUR \/ Jahr`/);
  assert.deepEqual(
    shop.options.map((option) => [option.value, option.description]),
    [
      ["gprod_1", "5.00 EUR"],
      ["rsp_1", "9.99 EUR / Monat"],
      ["rsp_1:year", "99.00 EUR / Jahr"],
      ["rsp_2", "3.00 EUR / Monat"],
    ]
  );

  const many = Array.from({ length: 13 }, (_, i) => ({ id: `rsp_${i}`, kind: "subscription", name: `S${i}`, price: 3, yearly_price: 30, currency: "EUR", stock: null }));
  const full = buildShop(many);
  assert.equal(full.options.length, 24);
  assert.equal(full.selectable.length, 12);
  assert.equal(full.overflow, 1);
});

test("purchases, the purchase DM and the DM when the role ends speak about the subscription", () => {
  const now = Date.parse("2026-12-13T00:00:00Z");
  const line = purchaseLine({ product: "VIP", amount: 9.99, currency: "EUR", created_at: "2026-12-01T00:00:00Z", delivered: true, grants_role: true, subscription: true, role_expires_at: "2027-01-04T00:00:00Z" }, now, "pl");
  assert.match(line, /Dostarczone · Subskrypcja$/);
  assert.doesNotMatch(line, /Rola/);

  const dm = deliveryBlocks({ product: "VIP", serverName: "Kotki", grantsRole: true, roleExpiresAt: "2027-01-04T00:00:00Z", subscription: { id: "rsub_1", renews_at: "2027-01-01T00:00:00Z" }, locale: "en" })
    .filter((block) => typeof block === "string")
    .join("\n");
  assert.match(dm, /Your role stays while your subscription is active\./);
  assert.match(dm, /Next payment on <t:1798761600:D>/);
  assert.doesNotMatch(dm, /It lasts until/);

  const ended = revocationBlocks({ product: "VIP", serverName: "Kotki", refunded: false, subscription: "ended", locale: "es" }).filter((block) => typeof block === "string").join("\n");
  assert.match(ended, /Suscripción finalizada[\s\S]*ha terminado/);
  const failed = revocationBlocks({ product: "VIP", serverName: "Kotki", refunded: false, subscription: "payment_failed", locale: "en" }).filter((block) => typeof block === "string").join("\n");
  assert.match(failed, /did not go through[\s\S]*\/subscriptions/);
  const refunded = revocationBlocks({ product: "VIP", serverName: "Kotki", refunded: true, subscription: "ended", locale: "en" }).filter((block) => typeof block === "string").join("\n");
  assert.match(refunded, /was refunded/);
});

test("/subscriptions lines show the status and the next date, and the manage button carries the subscription id", () => {
  const base = { product: "VIP", amount: 99, currency: "EUR", interval: "year", current_period_end: "2027-01-01T00:00:00Z" };
  assert.equal(subscriptionLine({ ...base, state: "active" }, "en"), "**VIP** · `99.00 EUR / year`\n-# Active · Renews <t:1798761600:D>");
  assert.match(subscriptionLine({ ...base, state: "canceling" }, "en"), /Active · Ends <t:1798761600:D>/);
  assert.match(subscriptionLine({ ...base, state: "past_due" }, "fr"), /Paiement échoué/);
  assert.match(subscriptionLine({ ...base, state: "ended" }, "en"), /-# Ended$/);

  const rendered = renderBotMessage("delivery", { locale: "it" }, { product: "VIP", documents: { subscriptionId: "rsub_0123456789abcdef" } });
  const action = rendered.blocks.find((block) => block.type === "action");
  assert.equal(action.customId, "qp_sub:rsub_0123456789abcdef");
  assert.equal(action.label, "Gestisci abbonamento");
  const panel = json(fromRender(rendered));
  assert.match(panel, /"custom_id":"qp_sub:rsub_0123456789abcdef"/);
  assert.equal(renderBotMessage("complete", null, { product: "VIP", documents: { subscriptionId: "bad id!" } }).blocks.some((block) => block.type === "action"), false);
});

function loop({ listing }) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "qp-subs-"));
  const dms = [];
  const calls = [];
  const held = new Set();
  const role = { id: ROLE, position: 1, managed: false, permissions: { bitfield: 0n } };
  const member = {
    roles: {
      cache: { has: (id) => held.has(id) },
      add: async (r) => held.add(r.id),
      remove: async (r) => held.delete(r.id),
    },
  };
  const guild = {
    id: GUILD,
    name: "Cool Server",
    channels: { cache: new Map() },
    roles: { cache: new Map([[ROLE, role]]), fetch: async () => null },
    members: { me: { permissions: { has: () => true }, roles: { highest: { position: 10 } } }, fetch: async () => member },
  };
  const client = {
    guilds: { fetch: async () => guild },
    users: { fetch: async (id) => ({ send: async (payload) => dms.push({ id, payload }) }) },
  };
  const api = async (route, { body } = {}) => {
    calls.push({ route, body });
    if (route === "/api/bot/deliveries") return { error: false, checkouts: [], deliveries: [], revocations: [], notices: [], ...listing };
    if (route.startsWith("/api/bot/deliveries/documents")) return { error: false, receipt_url: "https://pay.stripe.com/receipts/x", invoice_pdf: null };
    return { error: false };
  };
  const created = createDeliveryLoop({
    client,
    api,
    grantMemory: createGrantMemory(path.join(dir, "grants.json")),
    noticeLog: createNoticeLog(path.join(dir, "notices.json")),
    removalQueue: createRemovalQueue(path.join(dir, "removals.json")),
  });
  return { tick: () => created.tick(), dms, calls, held, close: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

const delivery = (sale, extra = {}) => ({
  sale_id: sale,
  guild_id: GUILD,
  discord_user_id: BUYER,
  grant_role_id: ROLE,
  delivery_message: null,
  delivery_code: null,
  product: "VIP",
  subscription: { id: "rsub_0123456789abcdef", interval: "month", renews_at: "2027-01-01T00:00:00Z" },
  ...extra,
});

test("a new subscription gets a DM with the manage button, and a renewal while the role is held gets none", async () => {
  const first = loop({ listing: { deliveries: [delivery("sale_1")] } });
  const renewal = loop({ listing: { deliveries: [delivery("sale_2", { silent: true })] } });
  try {
    await first.tick();
    assert.equal(first.dms.length, 1);
    const text = json(first.dms[0].payload.components[0]);
    assert.match(text, /Your role stays while your subscription is active/);
    assert.match(text, /"custom_id":"qp_sub:rsub_0123456789abcdef"/);
    assert.match(text, /pay\.stripe\.com\/receipts/);

    renewal.held.add(ROLE);
    await renewal.tick();
    assert.equal(renewal.dms.length, 0);
    assert.deepEqual(renewal.calls.filter((call) => call.route === "/api/bot/deliveries/complete").map((call) => call.body.sale_id), ["sale_2"]);
  } finally {
    first.close();
    renewal.close();
  }
});

test("a subscription role that ends for a failed payment is removed with a DM that says so", async () => {
  const w = loop({
    listing: {
      revocations: [{ sale_id: "sale_1", guild_id: GUILD, discord_user_id: BUYER, role_id: ROLE, product: "VIP", refunded: false, dispute_lost: false, delivered: true, role_granted: true, subscription: "payment_failed" }],
    },
  });
  try {
    w.held.add(ROLE);
    await w.tick();
    assert.equal(w.held.has(ROLE), false);
    assert.equal(w.dms.length, 1);
    assert.match(json(w.dms[0].payload.components[0]), /did not go through/);
  } finally {
    w.close();
  }
});
