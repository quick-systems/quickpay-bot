"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");

const {
  DIVIDER,
  durationLabel,
  buyOptionDescription,
  buyOptionValue,
  parseTipChoice,
  buyListingEntry,
  buildShop,
  purchaseLine,
  purchasesBody,
  deliveryBlocks,
  revocationBlocks,
  noticeBlocks,
  plainText,
} = require("../src/format");

function product(overrides = {}) {
  return {
    id: "p1",
    name: "VIP",
    description: null,
    price: 5,
    currency: "EUR",
    grants_role: false,
    role_duration_days: null,
    stock: null,
    ...overrides,
  };
}

test("durationLabel", () => {
  assert.equal(durationLabel(1), "1 day");
  assert.equal(durationLabel(30), "30 days");
  assert.equal(durationLabel(null), null);
  assert.equal(durationLabel(0), null);
});

test("buyOptionDescription follows the listing rule", () => {
  assert.equal(buyOptionDescription(product()), "5.00 EUR");
  assert.equal(buyOptionDescription(product({ stock: 7 })), "5.00 EUR · 7 left");
  assert.equal(
    buyOptionDescription(product({ stock: 3, grants_role: true, role_duration_days: 30 })),
    "5.00 EUR · 3 left · 30 days access"
  );
  assert.equal(buyOptionDescription(product({ grants_role: true, role_duration_days: null })), "5.00 EUR");
  assert.equal(buyOptionDescription(product({ grants_role: false, role_duration_days: 30 })), "5.00 EUR");
});

test("buyListingEntry shows the description and marks sold out", () => {
  assert.equal(
    buyListingEntry(product({ description: "Access to\nthe lounge" })),
    "**VIP** · `5.00 EUR`\n-# Access to the lounge"
  );
  assert.equal(buyListingEntry(product({ stock: 0 })), "~~VIP~~ · sold out");
});

test("buildShop keeps sold out products out of the menu", () => {
  const shop = buildShop([product({ id: "a" }), product({ id: "b", name: "Key", stock: 0 })]);
  assert.deepEqual(
    shop.selectable.map((p) => p.id),
    ["a"]
  );
  assert.match(shop.listing, /~~Key~~ · sold out/);
  assert.equal(shop.overflow, 0);
});

test("buildShop caps the menu at 25 and reports the rest", () => {
  const list = Array.from({ length: 30 }, (_, i) => product({ id: `p${i}`, name: `Item ${i}` }));
  const shop = buildShop(list);
  assert.equal(shop.selectable.length, 25);
  assert.equal(shop.overflow, 5);
  assert.ok(!shop.listing.includes("Item 29"));
});

test("buildShop stays inside its text budget", () => {
  const list = Array.from({ length: 25 }, (_, i) =>
    product({ id: `p${i}`, name: `Item ${i}`, description: "x".repeat(300) })
  );
  const shop = buildShop(list, { budget: 3200 });
  assert.ok(shop.listing.length <= 3200);
  assert.equal(shop.selectable.length, 25);
});

test("purchaseLine formats status, role and code", () => {
  const now = Date.parse("2026-11-24T12:00:00Z");
  const base = {
    product: "VIP",
    amount: 5,
    currency: "EUR",
    created_at: "2026-11-01T00:00:00Z",
    delivered: true,
    refunded: false,
    grants_role: true,
    code: null,
    role_expires_at: "2026-12-24T00:00:00Z",
    role_removed: false,
  };
  const created = Math.floor(Date.parse(base.created_at) / 1000);
  const expires = Math.floor(Date.parse(base.role_expires_at) / 1000);

  assert.equal(
    purchaseLine(base, now),
    `**VIP** · \`5.00 EUR\` · <t:${created}:d>\n-# Delivered · Role ends <t:${expires}:R>`
  );
  assert.match(purchaseLine({ ...base, role_removed: true }, now), /Delivered · Role ended/);
  assert.match(purchaseLine({ ...base, role_expires_at: "2026-11-01T00:00:00Z" }, now), /Role ended/);
  assert.match(purchaseLine({ ...base, refunded: true }, now), /-# Refunded$/);
  assert.match(purchaseLine({ ...base, delivered: false }, now), /-# Pending$/);
  assert.match(
    purchaseLine({ ...base, grants_role: false, code: "ABC-123" }, now),
    /-# Delivered\nCode: \|\|`ABC-123`\|\|$/
  );
  assert.match(purchaseLine({ ...base, grants_role: false, code: "a`b" }, now), /\|\|`` a`b ``\|\|/);
});

test("purchaseLine shows the seller message, capped so the list still fits", () => {
  const base = {
    product: "Guide",
    amount: 5,
    currency: "EUR",
    created_at: "2026-11-01T00:00:00Z",
    delivered: true,
    refunded: false,
    grants_role: false,
    code: null,
  };
  assert.match(purchaseLine({ ...base, message: "https://example.com/file" }), /-# From the seller:\nhttps:\/\/example\.com\/file$/);
  assert.doesNotMatch(purchaseLine({ ...base, message: null }), /From the seller/);

  const long = purchaseLine({ ...base, message: "x".repeat(1500) });
  assert.ok(long.length < 800);
  assert.match(long, /\.\.\.\n-# The full message is in the DM you got after buying\.$/);

  const { shown } = purchasesBody(Array.from({ length: 4 }, () => ({ ...base, message: "y".repeat(1500) })));
  assert.equal(shown, 4);
});

test("money uses whole units for zero-decimal currencies", () => {
  assert.equal(purchaseLine({ product: "X", amount: 500, currency: "JPY", created_at: null, delivered: true }).split("\n")[0], "**X** · `500 JPY`");
});

test("purchasesBody respects its budget", () => {
  const purchases = Array.from({ length: 15 }, (_, i) => ({
    product: `Item ${i}`,
    amount: 2,
    currency: "USD",
    created_at: "2026-11-01T00:00:00Z",
    delivered: true,
    refunded: false,
    grants_role: false,
    code: "C".repeat(500),
    role_expires_at: null,
    role_removed: false,
  }));
  const { body, shown } = purchasesBody(purchases, { budget: 3400 });
  assert.ok(body.length <= 3400);
  assert.ok(shown > 0 && shown < 15);
});

test("deliveryBlocks matches the buyer DM text", () => {
  const blocks = deliveryBlocks({
    product: "VIP",
    serverName: "Cool Server",
    grantsRole: true,
    roleExpiresAt: "2026-12-24T00:00:00Z",
    code: "KEY-1",
    message: "Welcome in.",
  });
  const until = Math.floor(Date.parse("2026-12-24T00:00:00Z") / 1000);
  assert.deepEqual(blocks, [
    "## Purchase complete",
    DIVIDER,
    "Thanks for your support. **VIP** is now yours.",
    `-# Your role has been added in **Cool Server**.\n-# It lasts until <t:${until}:D>.`,
    DIVIDER,
    "### Your code\n```\nKEY-1\n```",
    DIVIDER,
    "### From the seller\nWelcome in.",
    "-# Lost this message? Run /purchases in the server to see it again.",
  ]);
});

test("deliveryBlocks for a message only product", () => {
  assert.deepEqual(
    deliveryBlocks({ product: "Guide", grantsRole: false, code: null, message: "Here you go." }),
    [
      "## Purchase complete",
      DIVIDER,
      "Thanks for your support. **Guide** is now yours.",
      DIVIDER,
      "### From the seller\nHere you go.",
      "-# Lost this message? Run /purchases in the server to see it again.",
    ]
  );
});

test("deliveryBlocks for a permanent role has no end date", () => {
  const blocks = deliveryBlocks({ product: "VIP", serverName: "S", grantsRole: true, roleExpiresAt: null });
  assert.equal(blocks[3], "-# Your role has been added in **S**.");
  assert.equal(blocks.length, 4);
});

test("revocationBlocks", () => {
  assert.match(revocationBlocks({ product: "VIP", serverName: "S", refunded: false })[2], /access in \*\*S\*\* has ended/);
  assert.match(revocationBlocks({ product: "VIP", serverName: "S", refunded: true })[2], /was refunded, so the role was removed/);
});

test("revocationBlocks names a lost dispute", () => {
  const blocks = revocationBlocks({ product: "VIP", serverName: "S", refunded: false, disputeLost: true });
  assert.equal(blocks[0], "## Access ended");
  assert.match(blocks[2], /\*\*VIP\*\* purchase in \*\*S\*\* was reversed after a dispute with your bank, so the role was removed/);
  assert.equal(blocks.length, 3);
});

test("purchaseLine hides codes while a payment is disputed and after a lost dispute", () => {
  const now = Date.parse("2026-11-24T12:00:00Z");
  const base = {
    product: "Key",
    amount: 5,
    currency: "EUR",
    created_at: "2026-11-01T00:00:00Z",
    delivered: true,
    refunded: false,
    grants_role: true,
    code: "SECRET-1",
    message: "Enjoy",
    role_expires_at: "2026-12-24T00:00:00Z",
    role_removed: false,
    disputed: false,
    dispute_lost: false,
  };

  const open = purchaseLine({ ...base, disputed: true }, now);
  assert.match(open, /-# Delivered · Payment disputed · Role ends/);
  assert.doesNotMatch(open, /SECRET-1/);
  assert.match(open, /Codes are hidden until the dispute closes/);

  const held = purchaseLine({ ...base, delivered: false, disputed: true }, now);
  assert.match(held, /-# On hold, payment disputed/);
  assert.doesNotMatch(held, /SECRET-1/);

  const lost = purchaseLine({ ...base, dispute_lost: true }, now);
  assert.match(lost, /-# Reversed after a payment dispute$/m);
  assert.doesNotMatch(lost, /SECRET-1|Role ends|Enjoy|Codes are hidden/);

  assert.match(purchaseLine(base, now), /Code: \|\|`SECRET-1`\|\|/);
});

test("notice text is shown as plain text", () => {
  assert.equal(plainText("**hi** <@123> @everyone", 100), "\\*\\*hi\\*\\* \\<\\@123\\> \\@everyone");
  assert.equal(plainText("a\u0000b", 100), "a b");
  assert.equal(plainText("x".repeat(50), 10).length, 10);
  assert.deepEqual(noticeBlocks({ title: "# Payouts", body: "Moved." }), ["## \\# Payouts", DIVIDER, "Moved."]);
  assert.equal(noticeBlocks({ title: "", body: "x" })[0], "## quickpay");
});

test("pay what you want products show their floor and carry their range in the menu value", () => {
  const tip = product({ id: "gprod_1", price: 10, tip: { min: 2, max: 500, suggested: [5, 10] } });
  assert.equal(buyOptionDescription(tip), "Pay what you want, from 2.00 EUR");
  assert.equal(buyOptionDescription({ ...tip, currency: "JPY", tip: { min: 200, max: 5000, suggested: [] } }), "Pay what you want, from 200 JPY");
  assert.equal(buyOptionValue(tip), "tip|gprod_1|EUR|2|500");
  assert.equal(buyOptionValue(product()), "p1");
  assert.deepEqual(parseTipChoice("tip|gprod_1|EUR|2|500"), { id: "gprod_1", currency: "EUR", min: 2, max: 500 });
  assert.equal(buildShop([tip]).options[0].value, "tip|gprod_1|EUR|2|500");
  for (const value of ["p1", "tip|gprod_1|EUR|2", "tip|gprod_1|eur|2|500", "tip|gprod 1|EUR|2|500", "tip|gprod_1|EUR|9|5", "tip|gprod_1|EUR|x|5"]) {
    assert.equal(parseTipChoice(value), null, value);
  }
});
