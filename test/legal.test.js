"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");

const { buyerLegalNotice } = require("../src/format");

const LEGAL = {
  terms: "https://quickpay.example/terms?lang=en",
  privacy: "https://quickpay.example/privacy?lang=en",
};

test("the checkout reply links the terms and privacy policy when quickpay reports them", () => {
  const notice = buyerLegalNotice(LEGAL);
  assert.match(notice, /^-# You are buying from this server's seller/);
  assert.ok(notice.includes("[terms](https://quickpay.example/terms?lang=en)"));
  assert.ok(notice.includes("[privacy policy](https://quickpay.example/privacy?lang=en)"));
  assert.ok(!/[\u2013\u2014]/.test(notice));
});

test("an older quickpay without legal links keeps the reply unchanged", () => {
  for (const legal of [undefined, null, false, "x", 1, [], {}]) assert.equal(buyerLegalNotice(legal), null);
});

test("legal links that are not safe absolute https URLs are dropped", () => {
  const bad = [
    { terms: "http://quickpay.example/terms", privacy: LEGAL.privacy },
    { terms: LEGAL.terms, privacy: "javascript:alert(1)" },
    { terms: "/terms", privacy: LEGAL.privacy },
    { terms: "https://user:pass@quickpay.example/terms", privacy: LEGAL.privacy },
    { terms: "https://quickpay.example/terms)[x](https://evil.example", privacy: LEGAL.privacy },
    { terms: `https://quickpay.example/${"a".repeat(400)}`, privacy: LEGAL.privacy },
    { terms: LEGAL.terms, privacy: 42 },
    { terms: LEGAL.terms },
  ];
  for (const legal of bad) assert.equal(buyerLegalNotice(legal), null, JSON.stringify(legal));
  assert.ok(buyerLegalNotice({ terms: "http://localhost:3000/terms?lang=en", privacy: "http://localhost:3000/privacy?lang=en" }));
});

test("the /buy checkout reply passes the reported legal links to the notice, whatever the theme", () => {
  const source = fs.readFileSync(path.join(__dirname, "..", "src", "index.js"), "utf8");
  assert.match(source, /themed\("checkout", \{ url: data\.url, legal: buyerLegalNotice\(data\.legal, locale\) \}\)/);
  const { BOT_PRESETS, renderBotMessage } = require("../src/theme");
  const legal = buyerLegalNotice({ terms: "https://quickpay.kotelek.dev/terms", privacy: "https://quickpay.kotelek.dev/privacy" });
  for (const preset of [null, ...BOT_PRESETS.map((item) => item.theme)]) {
    const texts = renderBotMessage("checkout", preset, { url: "https://quickpay.kotelek.dev/pay/x", legal }).blocks.map((block) => block.text || "");
    assert.ok(texts.includes(legal));
  }
});
