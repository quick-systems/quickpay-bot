"use strict";

const assert = require("node:assert/strict");
const { test } = require("node:test");
const { StringSelectMenuBuilder } = require("discord.js");

const theme = require("../src/theme");
const { fromRender, message, ephemeral } = require("../src/ui");
const { createThemeCache } = require("../src/theme-cache");

const json = (payload) => JSON.parse(JSON.stringify(payload.components.map((c) => c.toJSON())));

test("without a saved theme the bot renders exactly the original panels", () => {
  const shop = theme.renderBotMessage("shop", null, { listing: "**VIP** 9.99 EUR", hasMenu: true, code: "SUMMER" });
  assert.equal(shop.color, 0xb66dff);
  assert.deepEqual(shop.blocks, [
    { type: "text", text: "## Shop" },
    { type: "divider" },
    { type: "text", text: "**VIP** 9.99 EUR" },
    { type: "divider" },
    { type: "text", text: "Discount code **SUMMER** will be applied at checkout." },
    { type: "select", placeholder: "Select a product" },
  ]);
  const done = theme.renderBotMessage("complete", undefined, { product: "VIP" });
  assert.equal(done.color, 0x2dd4a7);
  assert.equal(done.blocks.at(-1).text, "**VIP** is yours. Check your DMs for the details.");
  assert.equal(theme.renderBotMessage("expired", { colors: "broken" }, { product: "VIP" }).color, 0xed4245);
  assert.equal(theme.renderBotMessage("checkout", {}, { url: "https://x.test/p" }).blocks.find((b) => b.type === "link").label, "Pay now");
});

test("a saved theme changes colors, wording, headings, separators, media and timestamps", () => {
  const custom = {
    preset: "arcade",
    colors: { shop: "#123456", success: "#00ff00" },
    style: { headings: "small", separators: "space", timestamp: true, payEmoji: "🛒" },
    media: { thumbnailUrl: "https://cdn.example.com/logo.png", bannerUrl: "https://cdn.example.com/banner.png" },
    texts: { shopTitle: "Item shop", shopIntro: "Fresh drops every week", footer: "Blockhaven store", payButton: "Checkout" },
  };
  const shop = theme.renderBotMessage("shop", custom, { listing: "list", hasMenu: true }, Date.UTC(2026, 11, 6));
  assert.equal(shop.color, 0x123456);
  assert.deepEqual(shop.blocks[0], { type: "banner", url: "https://cdn.example.com/banner.png" });
  assert.deepEqual(shop.blocks[1], { type: "section", text: "**Item shop**\nFresh drops every week", thumbnail: "https://cdn.example.com/logo.png" });
  assert.equal(shop.blocks[2].type, "gap");
  assert.equal(shop.blocks.at(-1).text, `-# Blockhaven store\n-# <t:${Math.floor(Date.UTC(2026, 11, 6) / 1000)}:f>`);
  const checkout = theme.renderBotMessage("checkout", custom, { url: "https://pay.test/x" });
  assert.deepEqual(checkout.blocks.find((b) => b.type === "link"), { type: "link", text: "Your payment link is ready. Finish it in your browser.", label: "Checkout", url: "https://pay.test/x", emoji: "🛒" });
  assert.equal(theme.renderBotMessage("delivery", custom, { product: "VIP" }).color, 0x00ff00);
});

test("themes are validated: colors, lengths, links, emoji, mentions and unknown fields", () => {
  const { theme: clean, errors } = theme.sanitizeBotTheme({
    colors: { shop: "red", error: "#ABCDEF", nope: "#000000" },
    style: { headings: "huge", separators: "space", timestamp: "yes", payEmoji: "<a:x:1>" },
    media: { thumbnailUrl: "javascript:alert(1)", bannerUrl: "https://user:pw@x.test/a.png" },
    texts: { shopTitle: "x".repeat(81), shopIntro: "Hi @everyone and @here\u0000", checkoutTitle: "", payButton: 5 },
    extra: "<script>",
  });
  const paths = errors.map((error) => error.path).sort();
  assert.deepEqual(paths, ["colors.shop", "media.bannerUrl", "media.thumbnailUrl", "style.headings", "style.payEmoji", "style.timestamp", "texts.payButton", "texts.shopTitle"].sort());
  assert.equal(clean.colors.error, "#abcdef");
  assert.equal(clean.colors.shop, "#b66dff");
  assert.equal(clean.style.separators, "space");
  assert.equal(clean.texts.shopIntro, "Hi @​everyone and @​here");
  assert.equal("checkoutTitle" in clean.texts, false);
  assert.equal("extra" in clean, false);
  for (const emoji of ["🛒", "👑", "🕹️", "👍🏽", ""]) assert.equal(theme.sanitizeBotTheme({ style: { payEmoji: emoji } }).errors.length, 0, emoji);
  for (const emoji of ["abc", "<:x:123>", "🛒🛒🛒"]) assert.equal(theme.sanitizeBotTheme({ style: { payEmoji: emoji } }).errors.length, 1, emoji);
});

test("rendered panels respect Discord limits for labels, placeholders and total text", () => {
  const long = theme.renderBotMessage("shop", { texts: { shopIntro: "y".repeat(400) } }, { listing: "z".repeat(9000), hasMenu: true });
  const total = long.blocks.reduce((sum, block) => sum + (block.text || "").length + (block.placeholder || "").length, 0);
  assert.ok(total <= theme.BOT_TEXT_LIMIT, String(total));
  assert.ok(long.blocks.some((block) => block.type === "select"));
  for (const [key, spec] of Object.entries(theme.BOT_TEXTS)) {
    if (key === "payButton") assert.ok(spec.max <= 80);
    if (key === "selectPlaceholder") assert.ok(spec.max <= 150);
  }
  for (const preset of theme.BOT_PRESETS) {
    assert.deepEqual(theme.sanitizeBotTheme({ ...preset.theme, preset: preset.id }).errors, [], preset.id);
    for (const kind of ["shop", "empty", "closed", "checkout", "complete", "delivery", "purchases", "expired", "canceled", "error"]) {
      const out = theme.renderBotMessage(kind, preset.theme, { listing: "a", hasMenu: true, url: "https://x.test", product: "P", reason: "r" });
      assert.ok(out.blocks.length > 0 && Number.isInteger(out.color), `${preset.id} ${kind}`);
    }
  }
});

test("rendered blocks become valid Components V2 payloads with no pings", () => {
  const rendered = theme.renderBotMessage(
    "shop",
    { media: { thumbnailUrl: "https://cdn.example.com/t.png", bannerUrl: "https://cdn.example.com/b.png" }, texts: { shopIntro: "hi" } },
    { listing: "list", hasMenu: true }
  );
  const menu = new StringSelectMenuBuilder().setCustomId("qp_buy:").addOptions({ label: "VIP", value: "p1" });
  const payload = message(fromRender(rendered, { menu }));
  assert.deepEqual(payload.allowedMentions, { parse: [] });
  assert.deepEqual(ephemeral(fromRender(rendered, { menu })).allowedMentions, { parse: [] });
  const [container] = json(payload);
  assert.equal(container.accent_color, 0xb66dff);
  const types = container.components.map((c) => c.type);
  assert.equal(types[0], 12);
  assert.equal(container.components[0].items[0].media.url, "https://cdn.example.com/b.png");
  assert.equal(types[1], 9);
  assert.equal(container.components[1].accessory.media.url, "https://cdn.example.com/t.png");
  const select = container.components.find((c) => c.type === 1).components[0];
  assert.equal(select.custom_id, "qp_buy:");
  assert.equal(select.placeholder, "Select a product");
  const link = json(message(fromRender(theme.renderBotMessage("checkout", { style: { payEmoji: "🛒" } }, { url: "https://pay.test/x" }))))[0].components.find((c) => c.type === 9);
  assert.equal(link.accessory.style, 5);
  assert.equal(link.accessory.url, "https://pay.test/x");
  assert.equal(link.accessory.emoji.name, "🛒");
});

test("the theme cache refreshes after its TTL, shares in-flight loads and falls back to defaults", async () => {
  let clock = 0;
  const calls = [];
  let reply = { error: false, theme: { colors: { shop: "#010203" } } };
  const api = async (path) => {
    calls.push(path);
    if (reply instanceof Error) throw reply;
    return reply;
  };
  const cache = createThemeCache({ api, ttlMs: 1000, now: () => clock });
  const [a, b] = await Promise.all([cache.get("g1"), cache.get("g1")]);
  assert.equal(calls.length, 1);
  assert.equal(a.colors.shop, "#010203");
  assert.equal(b.colors.shop, "#010203");
  assert.equal((await cache.get("g1")).colors.shop, "#010203");
  assert.equal(calls.length, 1);
  clock = 2000;
  reply = new Error("down");
  assert.equal((await cache.get("g1")).colors.shop, "#010203");
  reply = { error: false, theme: null };
  clock = 4000;
  assert.equal((await cache.get("g1")).colors.shop, "#b66dff");
  cache.remember("g2", { colors: { shop: "#0000ff" } });
  assert.equal((await cache.get("g2")).colors.shop, "#0000ff");
  assert.equal(calls.filter((path) => path.includes("g2")).length, 0);
  assert.equal((await cache.get(null)).colors.shop, "#b66dff");
  assert.match(calls[0], /^\/api\/bot\/theme\?guild_id=g1$/);
});
