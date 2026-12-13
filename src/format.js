"use strict";

const { tr } = require("./i18n");

const DIVIDER = Symbol("divider");
const MAX_MENU_OPTIONS = 25;
const SHOP_BUDGET = 3200;
const PURCHASES_BUDGET = 3400;
const PURCHASE_MESSAGE_MAX = 600;
const ZERO_DECIMAL = new Set(["JPY"]);

function money(amount, currency) {
  return `${Number(amount).toFixed(ZERO_DECIMAL.has(currency) ? 0 : 2)} ${currency}`;
}

function unix(iso) {
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? Math.floor(ms / 1000) : null;
}

function durationLabel(days, locale = "en") {
  const n = Number(days);
  if (!Number.isInteger(n) || n <= 0) return null;
  return tr(locale, "{count} days", { count: n });
}

function isSoldOut(product) {
  return product.stock === 0;
}

const isSubscription = (product) => product?.kind === "subscription";

const perMonth = (product, locale) => tr(locale, "{price} / month", { price: money(product.price, product.currency) });

const perYear = (product, locale) =>
  typeof product.yearly_price === "number" ? tr(locale, "{price} / year", { price: money(product.yearly_price, product.currency) }) : null;

function buyOptionDescription(product, locale = "en") {
  if (isSubscription(product)) return [perMonth(product, locale), perYear(product, locale)].filter(Boolean).join(" · ").slice(0, 100);
  const parts = [
    product.tip
      ? tr(locale, "Pay what you want, from {amount}", { amount: money(product.tip.min, product.currency) })
      : money(product.price, product.currency),
  ];
  if (typeof product.stock === "number") parts.push(tr(locale, "{count} left", { count: product.stock }));
  const duration = product.grants_role ? durationLabel(product.role_duration_days, locale) : null;
  if (duration) parts.push(tr(locale, "{duration} access", { duration }));
  return parts.join(" · ").slice(0, 100);
}

// Pay what you want products carry their range in the menu value, so the amount form opens at once.
function buyOptionValue(product) {
  if (!product.tip) return product.id;
  return `tip|${product.id}|${product.currency}|${product.tip.min}|${product.tip.max}`;
}

function parseTipChoice(value) {
  const parts = String(value ?? "").split("|");
  if (parts.length !== 5 || parts[0] !== "tip") return null;
  const [, id, currency, min, max] = parts;
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(id) || !/^[A-Z]{3}$/.test(currency)) return null;
  const low = Number(min);
  const high = Number(max);
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) return null;
  return { id, currency, min: low, max: high };
}

function oneLine(value, max) {
  const flat = String(value ?? "").replace(/\s+/g, " ").trim();
  if (!flat) return "";
  return flat.length > max ? flat.slice(0, max - 3).trimEnd() + "..." : flat;
}

function buyListingEntry(product, descriptionMax = 300, locale = "en") {
  if (isSoldOut(product)) return `~~${product.name}~~ · ${tr(locale, "sold out")}`;
  const head = `**${product.name}** · \`${buyOptionDescription(product, locale)}\``;
  const description = oneLine(product.description, descriptionMax);
  return description ? `${head}\n-# ${description}` : head;
}

// Menu entries for one product. A subscription with a yearly price gets a second entry whose value ends in ":year".
function menuOptions(product, locale = "en") {
  if (!isSubscription(product)) return [{ label: product.name, description: buyOptionDescription(product, locale), value: buyOptionValue(product) }];
  const yearly = perYear(product, locale);
  return [
    { label: product.name, description: perMonth(product, locale).slice(0, 100), value: product.id },
    ...(yearly ? [{ label: product.name, description: yearly.slice(0, 100), value: `${product.id}:year` }] : []),
  ];
}

function buildShop(products, { maxOptions = MAX_MENU_OPTIONS, budget = SHOP_BUDGET, locale = "en" } = {}) {
  const list = Array.isArray(products) ? products : [];
  const buyable = list.filter((p) => !isSoldOut(p));
  const selectable = [];
  const options = [];
  for (const product of buyable) {
    const entries = menuOptions(product, locale);
    if (options.length + entries.length > maxOptions) break;
    selectable.push(product);
    options.push(...entries);
  }
  const shownIds = new Set(selectable.map((p) => p.id));
  const listed = list.filter((p) => shownIds.has(p.id) || isSoldOut(p));

  let listing = "";
  let hidden = 0;
  for (const max of [300, 120, 0]) {
    const entries = listed.map((p) => buyListingEntry(p, max, locale));
    listing = "";
    hidden = 0;
    for (let i = 0; i < entries.length; i++) {
      const next = listing ? `${listing}\n\n${entries[i]}` : entries[i];
      if (next.length > budget) {
        hidden = entries.length - i;
        break;
      }
      listing = next;
    }
    if (!hidden) break;
  }

  return {
    selectable,
    options,
    listing,
    hiddenCount: hidden,
    overflow: buyable.length - selectable.length,
  };
}

function purchaseStatus(purchase, locale = "en") {
  if (purchase.refunded) return tr(locale, "Refunded");
  if (purchase.dispute_lost) return tr(locale, "Reversed after a payment dispute");
  if (purchase.disputed) return purchase.delivered ? tr(locale, "Delivered · Payment disputed") : tr(locale, "On hold, payment disputed");
  if (purchase.delivered) return tr(locale, "Delivered");
  return tr(locale, "Pending");
}

function isReversed(purchase) {
  return Boolean(purchase.refunded || purchase.dispute_lost);
}

function inlineCode(code) {
  const value = String(code);
  return value.includes("`") ? `\`\` ${value} \`\`` : `\`${value}\``;
}

function purchaseLine(purchase, now = Date.now(), locale = "en") {
  const created = unix(purchase.created_at);
  const head =
    `**${purchase.product}** · \`${money(purchase.amount, purchase.currency)}\`` +
    (created ? ` · <t:${created}:d>` : "");

  const details = [purchaseStatus(purchase, locale)];
  if (purchase.subscription) details.push(tr(locale, "Subscription"));
  else if (purchase.grants_role && !isReversed(purchase) && purchase.delivered) {
    const expires = unix(purchase.role_expires_at);
    if (purchase.role_removed || (expires && expires * 1000 <= now)) details.push(tr(locale, "Role ended"));
    else if (expires) details.push(tr(locale, "Role ends {time}", { time: `<t:${expires}:R>` }));
  }

  const lines = [head, `-# ${details.join(" · ")}`];
  const withheld = isReversed(purchase) || Boolean(purchase.disputed);
  if (purchase.code && !withheld) lines.push(`${tr(locale, "Code")}: ||${inlineCode(purchase.code)}||`);
  if (purchase.disputed && !isReversed(purchase)) lines.push(tr(locale, "-# Codes are hidden until the dispute closes."));
  const message = isReversed(purchase) ? "" : String(purchase.message ?? "").trim();
  if (message) {
    const short =
      message.length > PURCHASE_MESSAGE_MAX
        ? `${message.slice(0, PURCHASE_MESSAGE_MAX - 3).trimEnd()}...\n${tr(locale, "-# The full message is in the DM you got after buying.")}`
        : message;
    lines.push(`-# ${tr(locale, "From the seller")}:\n${short}`);
  }
  return lines.join("\n");
}

function purchasesBody(purchases, { budget = PURCHASES_BUDGET, now = Date.now(), locale = "en" } = {}) {
  let body = "";
  let shown = 0;
  for (const purchase of purchases) {
    const line = purchaseLine(purchase, now, locale);
    const next = body ? `${body}\n\n${line}` : line;
    if (next.length > budget) break;
    body = next;
    shown++;
  }
  return { body, shown };
}

function deliveryBlocks({ product, serverName, grantsRole, roleExpiresAt, code, message, subscription = null, locale = "en" }) {
  const blocks = [`## ${tr(locale, "Purchase complete")}`, DIVIDER, tr(locale, "Thanks for your support. **{product}** is now yours.", { product })];

  if (grantsRole) {
    const lines = [tr(locale, "-# Your role has been added in **{server}**.", { server: serverName ?? tr(locale, "the server") })];
    const until = unix(subscription ? subscription.renews_at : roleExpiresAt);
    if (subscription) {
      lines.push(tr(locale, "-# Your role stays while your subscription is active."));
      if (until) lines.push(tr(locale, "-# Next payment on {date}.", { date: `<t:${until}:D>` }));
    } else if (until) lines.push(tr(locale, "-# It lasts until {date}.", { date: `<t:${until}:D>` }));
    blocks.push(lines.join("\n"));
  }
  if (code) blocks.push(DIVIDER, `### ${tr(locale, "Your code")}\n\`\`\`\n${code}\n\`\`\``);
  if (message) blocks.push(DIVIDER, `### ${tr(locale, "From the seller")}\n${message}`);
  if (code || message) blocks.push("-# Lost this message? Run /purchases in the server to see it again.");

  return blocks;
}

function revocationBlocks({ product, serverName, refunded, disputeLost = false, subscription = null, locale = "en" }) {
  const values = { product, server: serverName };
  if (disputeLost) {
    return [
      `## ${tr(locale, "Access ended")}`,
      DIVIDER,
      tr(locale, "The payment for your **{product}** purchase in **{server}** was reversed after a dispute with your bank, so the role was removed.", values),
    ];
  }
  if (refunded) {
    return [
      `## ${tr(locale, "Purchase refunded")}`,
      DIVIDER,
      tr(locale, "Your **{product}** purchase in **{server}** was refunded, so the role was removed.", values),
    ];
  }
  if (subscription === "payment_failed") {
    return [
      `## ${tr(locale, "Payment did not go through")}`,
      DIVIDER,
      tr(locale, "The payment for your **{product}** subscription in **{server}** did not go through, so the role was removed.", values),
      tr(locale, "-# Update your payment method with /subscriptions to get it back."),
    ];
  }
  if (subscription === "ended") {
    return [
      `## ${tr(locale, "Subscription ended")}`,
      DIVIDER,
      tr(locale, "Your **{product}** subscription in **{server}** has ended, so the role was removed.", values),
      tr(locale, "-# Run /buy in the server to subscribe again."),
    ];
  }
  return [
    `## ${tr(locale, "Access ended")}`,
    DIVIDER,
    tr(locale, "Your **{product}** access in **{server}** has ended.", values),
    tr(locale, "-# Run /buy in the server to get it again."),
  ];
}

const SUBSCRIPTION_PROBLEMS = new Set(["past_due", "unpaid", "incomplete"]);

function subscriptionLine(subscription, locale = "en") {
  const price =
    subscription.interval === "year"
      ? tr(locale, "{price} / year", { price: money(subscription.amount, subscription.currency) })
      : tr(locale, "{price} / month", { price: money(subscription.amount, subscription.currency) });
  const date = unix(subscription.current_period_end);
  let status;
  if (SUBSCRIPTION_PROBLEMS.has(subscription.state)) status = tr(locale, "Payment failed");
  else if (subscription.state === "ended" || subscription.state === "paused") status = tr(locale, "Ended");
  else if (subscription.state === "canceling") status = [tr(locale, "Active"), date ? tr(locale, "Ends {date}", { date: `<t:${date}:D>` }) : null].filter(Boolean).join(" · ");
  else status = [tr(locale, "Active"), date ? tr(locale, "Renews {date}", { date: `<t:${date}:D>` }) : null].filter(Boolean).join(" · ");
  return `**${subscription.product}** · \`${price}\`\n-# ${status}`;
}

const NOTICE_TITLE_MAX = 100;
const NOTICE_BODY_MAX = 1500;

function plainText(value, max) {
  const flat = String(value ?? "")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .trim()
    .slice(0, max);
  return flat.replace(/[\\`*_~|<>#\-[\]()@:]/g, "\\$&");
}

function noticeBlocks({ title, body }) {
  return [`## ${plainText(title, NOTICE_TITLE_MAX) || "quickpay"}`, DIVIDER, plainText(body, NOTICE_BODY_MAX)].filter(Boolean);
}

const LEGAL_URL_MAX = 300;

function legalUrl(value) {
  if (typeof value !== "string" || value.length > LEGAL_URL_MAX) return null;
  let url;
  try {
    url = new URL(value);
  } catch {
    return null;
  }
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) return null;
  if (url.username || url.password) return null;
  if (/[\s()<>[\]\\`*_~|]/.test(url.href)) return null;
  return url.href;
}

function buyerLegalNotice(legal, locale = "en") {
  if (!legal || typeof legal !== "object") return null;
  const terms = legalUrl(legal.terms);
  const privacy = legalUrl(legal.privacy);
  if (!terms || !privacy) return null;
  return tr(
    locale,
    "-# You are buying from this server's seller, who is responsible for this purchase and its delivery. quickpay runs the checkout. See the [terms]({terms}) and the [privacy policy]({privacy}).",
    { terms, privacy }
  );
}

module.exports = {
  DIVIDER,
  MAX_MENU_OPTIONS,
  money,
  unix,
  durationLabel,
  isSoldOut,
  buyOptionDescription,
  buyOptionValue,
  parseTipChoice,
  buyListingEntry,
  buildShop,
  purchaseStatus,
  purchaseLine,
  purchasesBody,
  deliveryBlocks,
  revocationBlocks,
  menuOptions,
  subscriptionLine,
  plainText,
  noticeBlocks,
  buyerLegalNotice,
};
