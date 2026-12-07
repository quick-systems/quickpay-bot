"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const { BOT_LOCALES, botLocale, discordLocalizations, localeFromDiscord, tr, trKnown } = require("../src/i18n");
const { BOT_PRESETS, BOT_TEXTS, renderBotMessage } = require("../src/theme");
const { buildShop, buyerLegalNotice, deliveryBlocks, purchasesBody, revocationBlocks } = require("../src/format");
const { createThemeCache } = require("../src/theme-cache");

const texts = (message) => message.blocks.map((block) => [block.text, block.label, block.placeholder].filter(Boolean).join(" ")).join("\n");

test("every bot fallback text and preset text has a translation in every language", () => {
  const english = [
    ...Object.values(BOT_TEXTS).map((spec) => spec.fallback).filter(Boolean),
    ...BOT_PRESETS.flatMap((preset) => Object.values(preset.theme.texts ?? {})),
  ];
  const sameWord = new Set(["de:Shop", "de:Store", "it:Store", "fr:Catalogue", "nl:Shop", "nl:Store", "sv:Store", "nb:Store", "da:Store", "da:Shop", "ro:Store", "tr:Store"]);
  for (const locale of BOT_LOCALES.filter((code) => code !== "en")) {
    for (const text of english) {
      const out = trKnown(locale, text);
      if (!sameWord.has(`${locale}:${text}`)) assert.notEqual(out, text, `${locale}: ${text}`);
      for (const placeholder of text.match(/\{\w+\}/g) ?? []) assert.ok(out.includes(placeholder), `${locale} keeps ${placeholder} in ${text}`);
    }
  }
});

test("bot panels speak the server language and English stays exactly as before", () => {
  const data = { url: "https://quickpay.kotelek.dev/pay/x", product: "VIP", hasMenu: true, code: "SAVE10" };
  const english = texts(renderBotMessage("checkout", null, data));
  assert.equal(texts(renderBotMessage("checkout", { locale: "en" }, data)), english);
  assert.match(english, /Almost there/);
  assert.match(texts(renderBotMessage("checkout", { locale: "pl" }, data)), /Prawie gotowe[\s\S]*Zapłać teraz/);
  assert.match(texts(renderBotMessage("shop", { locale: "de" }, data)), /Rabattcode \*\*SAVE10\*\*[\s\S]*Produkt auswählen/);
  assert.match(texts(renderBotMessage("expired", { locale: "fr" }, data)), /Le lien pour \*\*VIP\*\* a expiré/);
  assert.match(texts(renderBotMessage("complete", { locale: "cs" }, { product: "VIP", dmSent: false })), /zavřené soukromé zprávy/);
  const royal = { ...BOT_PRESETS.find((preset) => preset.id === "royal").theme, locale: "es" };
  assert.match(texts(renderBotMessage("shop", royal, data)), /Tesoro real/);
  const custom = { ...royal, texts: { ...royal.texts, shopTitle: "Sklep Kotka" } };
  assert.match(texts(renderBotMessage("shop", custom, data)), /Sklep Kotka/);
  assert.equal(botLocale("xx"), "en");
});

test("lists, purchases, DMs and the legal notice follow the language, plurals included", () => {
  const shop = buildShop([{ id: "a", name: "VIP", price: 5, currency: "PLN", stock: 3, grants_role: true, role_duration_days: 5 }, { id: "b", name: "Key", price: 2, currency: "PLN", stock: 0 }], { locale: "pl" });
  assert.match(shop.listing, /zostały 3 · dostęp na 5 dni/);
  assert.match(shop.listing, /~~Key~~ · wyprzedane/);
  assert.equal(tr("cs", "{count} days", { count: 1 }), "1 den");
  assert.equal(tr("cs", "{count} days", { count: 3 }), "3 dny");
  assert.equal(tr("en", "{count} days", { count: 1 }), "1 day");
  const { body } = purchasesBody([{ product: "VIP", amount: 5, currency: "EUR", created_at: "2026-12-01T00:00:00Z", delivered: true, code: "ABC" }], { locale: "it" });
  assert.match(body, /Consegnato/);
  assert.match(body, /Codice: \|\|`ABC`\|\|/);
  const dm = deliveryBlocks({ product: "VIP", serverName: "Kotki", grantsRole: true, code: "C-1", locale: "pt" }).filter((block) => typeof block === "string");
  assert.match(dm.join("\n"), /Seu cargo foi adicionado em \*\*Kotki\*\*/);
  assert.match(dm.join("\n"), /### Seu código/);
  assert.ok(dm.includes("-# Lost this message? Run /purchases in the server to see it again."));
  assert.match(revocationBlocks({ product: "VIP", serverName: "Kotki", refunded: true, locale: "de" }).filter((block) => typeof block === "string").join("\n"), /wurde erstattet/);
  const notice = buyerLegalNotice({ terms: "https://quickpay.kotelek.dev/terms?lang=pl", privacy: "https://quickpay.kotelek.dev/privacy?lang=pl" }, "pl");
  assert.match(notice, /\[regulamin\]\(https:\/\/quickpay\.kotelek\.dev\/terms\?lang=pl\)/);
});

test("server answers from quickpay are translated, including the ones with numbers", () => {
  assert.equal(trKnown("pl", "This product is sold out."), "Ten produkt jest wyprzedany.");
  assert.equal(trKnown("es", "You can buy this product at most 3 times."), "Puedes comprar este producto como máximo 3 veces.");
  assert.equal(trKnown("fr", "Minimum order value is 2.00 EUR"), "Le montant minimum de commande est de 2.00 EUR");
  assert.equal(trKnown("pl", "Something nobody translated"), "Something nobody translated");
  assert.equal(trKnown("en", "This product is sold out."), "This product is sold out.");
});

test("slash commands carry Discord localizations and user locales map back", () => {
  const map = discordLocalizations("Buy a product from this server");
  assert.deepEqual(Object.keys(map).sort(), ["cs", "da", "de", "es-ES", "fi", "fr", "hu", "it", "ja", "nl", "no", "pl", "pt-BR", "ro", "sv-SE", "tr", "uk"]);
  assert.equal(localeFromDiscord("no"), "nb");
  assert.equal(localeFromDiscord("sv-SE"), "sv");
  assert.equal(localeFromDiscord("pt-BR"), "pt");
  assert.equal(localeFromDiscord("es-419"), "es");
  assert.equal(localeFromDiscord("en-US"), "en");
  assert.equal(localeFromDiscord("ja"), "ja");
  assert.equal(localeFromDiscord("ko"), "en");
});

test("the theme cache keeps the server language next to its theme", async () => {
  const calls = [];
  const cache = createThemeCache({ api: async (url) => (calls.push(url), { error: false, theme: null, locale: "cs" }) });
  const theme = await cache.get("123456789012345678");
  assert.equal(theme.locale, "cs");
  cache.remember("223456789012345678", null, "nope");
  assert.equal((await cache.get("223456789012345678")).locale, "en");
  assert.equal(calls.length, 1);
});
