"use strict";

const { botLocale, tr, trKnown } = require("./i18n");

const BOT_THEME_VERSION = 1;
const BOT_MAX_VARIANTS = 6;
const BOT_TEXT_LIMIT = 3800;

const BOT_COLOR_KEYS = ["primary", "shop", "checkout", "purchases", "success", "error", "warning", "info"];

const BOT_COLOR_LABELS = {
  primary: "Primary",
  shop: "Shop panel",
  checkout: "Checkout panel",
  purchases: "Purchases panel",
  success: "Success and delivery",
  error: "Errors",
  warning: "Warnings",
  info: "Info and help",
};

const BOT_TEXTS = {
  shopTitle: { label: "Shop title", max: 80, fallback: "Shop" },
  shopIntro: { label: "Shop intro", max: 400, fallback: "", optional: true },
  codeNotice: { label: "Discount code notice", max: 200, fallback: "Discount code **{code}** will be applied at checkout.", placeholders: ["code"] },
  selectPlaceholder: { label: "Product menu placeholder", max: 150, fallback: "Select a product" },
  soldOut: { label: "Sold out text", max: 200, fallback: "Everything here is sold out right now. Check back later." },
  emptyTitle: { label: "No products title", max: 80, fallback: "Nothing on sale" },
  emptyBody: { label: "No products text", max: 200, fallback: "This server has no products yet." },
  closedTitle: { label: "Shop closed title", max: 80, fallback: "Shop not open yet" },
  checkoutTitle: { label: "Checkout title", max: 80, fallback: "Almost there" },
  checkoutBody: { label: "Checkout text", max: 300, fallback: "Your payment link is ready. Finish it in your browser." },
  payButton: { label: "Pay button label", max: 80, fallback: "Pay now" },
  checkoutFooter: { label: "Checkout footnote", max: 200, fallback: "Once payment succeeds your product is delivered automatically and you get a DM." },
  completeTitle: { label: "Payment complete title", max: 80, fallback: "Payment complete" },
  completeBody: { label: "Payment complete text", max: 200, fallback: "**{product}** is yours. Check your DMs for the details.", placeholders: ["product"] },
  deliveryTitle: { label: "Delivery DM title", max: 80, fallback: "Purchase complete" },
  deliveryBody: { label: "Delivery DM text", max: 300, fallback: "Thanks for your support. **{product}** is now yours.", placeholders: ["product"] },
  deliveryFooter: { label: "Delivery DM footnote", max: 200, fallback: "Lost this message? Run /purchases in the server to see it again." },
  purchasesTitle: { label: "Purchases title", max: 80, fallback: "Your purchases" },
  purchasesEmpty: { label: "No purchases text", max: 200, fallback: "You have not bought anything here yet. Use /buy to see what is on sale." },
  errorTitle: { label: "Error title", max: 80, fallback: "Something went wrong" },
  expiredTitle: { label: "Expired link title", max: 80, fallback: "Payment link expired" },
  canceledTitle: { label: "Canceled checkout title", max: 80, fallback: "Payment canceled" },
  footer: { label: "Footer on every panel", max: 120, fallback: "", optional: true },
};

const BOT_OPTIONS = {
  headings: ["large", "medium", "small"],
  separators: ["lines", "space"],
  timestamp: [true, false],
};

const preset = (id, name, description, colors, style, texts = {}) => ({
  id,
  name,
  description,
  theme: {
    version: BOT_THEME_VERSION,
    colors,
    style: { headings: "large", separators: "lines", timestamp: false, payEmoji: "", ...style },
    media: { thumbnailUrl: "", bannerUrl: "" },
    texts,
  },
});

const BOT_PRESETS = [
  preset(
    "quickpay",
    "Quickpay",
    "The original violet panels with clear dividers.",
    { primary: "#b66dff", shop: "#b66dff", checkout: "#b66dff", purchases: "#b66dff", success: "#2dd4a7", error: "#ed4245", warning: "#f5b041", info: "#5865f2" },
    {}
  ),
  preset(
    "minimal",
    "Minimal",
    "Quiet grey panels, small headings and air instead of lines.",
    { primary: "#99aab5", shop: "#99aab5", checkout: "#99aab5", purchases: "#99aab5", success: "#57f287", error: "#ed4245", warning: "#fee75c", info: "#99aab5" },
    { headings: "small", separators: "space" },
    { shopTitle: "Store", checkoutTitle: "Checkout ready", payButton: "Open checkout" }
  ),
  preset(
    "arcade",
    "Arcade",
    "Loud neon colors, big headings, emoji and a timestamp on every panel.",
    { primary: "#ff2bd6", shop: "#ff2bd6", checkout: "#00e5ff", purchases: "#ffd400", success: "#39ff14", error: "#ff3b3b", warning: "#ffd400", info: "#00e5ff" },
    { headings: "large", separators: "lines", timestamp: true, payEmoji: "🕹️" },
    { shopTitle: "🎮 Item shop", checkoutTitle: "⚡ Ready, player one", payButton: "Insert coin", completeTitle: "🏆 Unlocked", deliveryTitle: "🏆 Loot delivered" }
  ),
  preset(
    "royal",
    "Royal",
    "Gold and deep purple with medium headings, made for ranks and perks.",
    { primary: "#d4af37", shop: "#d4af37", checkout: "#8e44ad", purchases: "#d4af37", success: "#27ae60", error: "#c0392b", warning: "#e67e22", info: "#8e44ad" },
    { headings: "medium", separators: "lines", payEmoji: "👑" },
    { shopTitle: "Royal treasury", checkoutTitle: "Your order awaits", payButton: "Complete purchase", deliveryTitle: "Welcome to the court" }
  ),
  preset(
    "business",
    "Business",
    "Navy and steel, plain wording and timestamps for record keeping.",
    { primary: "#3b82f6", shop: "#3b82f6", checkout: "#3b82f6", purchases: "#64748b", success: "#22c55e", error: "#ef4444", warning: "#f59e0b", info: "#64748b" },
    { headings: "medium", separators: "lines", timestamp: true },
    { shopTitle: "Catalogue", checkoutTitle: "Payment link", payButton: "Pay securely", completeTitle: "Order confirmed", deliveryTitle: "Order confirmation" }
  ),
];

const DEFAULT_BOT_THEME = BOT_PRESETS[0].theme;

const HEX = /^#[0-9a-f]{6}$/;
const EMOJI = /^(?:\p{Extended_Pictographic}(?:️|‍\p{Extended_Pictographic}|\p{Emoji_Modifier})*){1,2}$/u;

function isPlain(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function copy(value) {
  return JSON.parse(JSON.stringify(value));
}

function botPreset(id) {
  return BOT_PRESETS.find((item) => item.id === id) || null;
}

function cleanBotText(value, max) {
  if (typeof value !== "string") return "";
  return value
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, " ")
    .replace(/@(everyone|here)/gi, "@​$1")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, max);
}

function botImageUrl(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  const text = value.trim();
  if (text.length > 512) return null;
  let url;
  try {
    url = new URL(text);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || url.username || url.password) return null;
  return url.toString();
}

function sanitizeBotTheme(input) {
  const errors = [];
  const source = isPlain(input) ? input : {};
  const base = botPreset(source.preset) ? botPreset(source.preset).theme : DEFAULT_BOT_THEME;
  const theme = copy(base);
  theme.preset = botPreset(source.preset) ? source.preset : null;

  const colors = isPlain(source.colors) ? source.colors : {};
  for (const key of BOT_COLOR_KEYS) {
    if (colors[key] === undefined) continue;
    const value = typeof colors[key] === "string" ? colors[key].trim().toLowerCase() : "";
    if (HEX.test(value)) theme.colors[key] = value;
    else errors.push({ path: `colors.${key}`, message: `${BOT_COLOR_LABELS[key]} must be a #rrggbb color` });
  }

  const style = isPlain(source.style) ? source.style : {};
  if (style.headings !== undefined) {
    if (BOT_OPTIONS.headings.includes(style.headings)) theme.style.headings = style.headings;
    else errors.push({ path: "style.headings", message: "Unknown heading size" });
  }
  if (style.separators !== undefined) {
    if (BOT_OPTIONS.separators.includes(style.separators)) theme.style.separators = style.separators;
    else errors.push({ path: "style.separators", message: "Unknown separator style" });
  }
  if (style.timestamp !== undefined) {
    if (typeof style.timestamp === "boolean") theme.style.timestamp = style.timestamp;
    else errors.push({ path: "style.timestamp", message: "Timestamp must be on or off" });
  }
  if (style.payEmoji !== undefined) {
    const emoji = typeof style.payEmoji === "string" ? style.payEmoji.trim() : null;
    if (emoji === "" || (emoji && emoji.length <= 16 && EMOJI.test(emoji))) theme.style.payEmoji = emoji;
    else errors.push({ path: "style.payEmoji", message: "Use one standard emoji or leave it empty" });
  }

  const media = isPlain(source.media) ? source.media : {};
  for (const key of ["thumbnailUrl", "bannerUrl"]) {
    if (media[key] === undefined) continue;
    const url = botImageUrl(media[key]);
    if (url === null) errors.push({ path: `media.${key}`, message: "Images must be https links up to 512 characters" });
    else theme.media[key] = url;
  }

  const texts = isPlain(source.texts) ? source.texts : {};
  theme.texts = isPlain(theme.texts) ? theme.texts : {};
  for (const [key, spec] of Object.entries(BOT_TEXTS)) {
    if (texts[key] === undefined) continue;
    if (typeof texts[key] !== "string") {
      errors.push({ path: `texts.${key}`, message: `${spec.label} must be text` });
      continue;
    }
    if (texts[key].length > spec.max) {
      errors.push({ path: `texts.${key}`, message: `${spec.label} can be at most ${spec.max} characters` });
      continue;
    }
    const value = cleanBotText(texts[key], spec.max);
    if (!value && !spec.optional) {
      if (isPlain(base.texts) && base.texts[key]) theme.texts[key] = base.texts[key];
      else delete theme.texts[key];
      continue;
    }
    theme.texts[key] = value;
  }

  theme.version = BOT_THEME_VERSION;
  return { theme, errors };
}

function storedBotTheme(value) {
  if (!isPlain(value)) return null;
  return sanitizeBotTheme(value).theme;
}

function botText(theme, key, values = {}, locale = "en") {
  const spec = BOT_TEXTS[key];
  const own = theme && isPlain(theme.texts) && typeof theme.texts[key] === "string" ? theme.texts[key] : undefined;
  const template = own === undefined || (!own && !spec.optional) ? tr(locale, spec.fallback) : trKnown(locale, own);
  return template.replace(/\{(product|code)\}/g, (match, name) => (values[name] === undefined ? match : String(values[name])));
}

function colorNumber(hex) {
  return HEX.test(hex) ? parseInt(hex.slice(1), 16) : 0xb66dff;
}

function heading(theme, text) {
  const size = theme.style.headings;
  if (size === "small") return `**${text}**`;
  return `${size === "medium" ? "###" : "##"} ${text}`;
}

function separator(theme) {
  return { type: theme.style.separators === "space" ? "gap" : "divider" };
}

function footerBlock(theme, now, locale) {
  const lines = [];
  const footer = botText(theme, "footer", {}, locale);
  if (footer) lines.push(`-# ${footer}`);
  if (theme.style.timestamp) lines.push(`-# <t:${Math.floor(now / 1000)}:f>`);
  return lines.length ? { type: "text", text: lines.join("\n") } : null;
}

function header(theme, title, intro, withThumbnail) {
  const text = intro ? `${heading(theme, title)}\n${intro}` : heading(theme, title);
  const thumbnail = withThumbnail && theme.media.thumbnailUrl ? theme.media.thumbnailUrl : null;
  return thumbnail ? { type: "section", text, thumbnail } : { type: "text", text };
}

function fit(blocks) {
  const fixed = blocks.reduce((sum, block) => sum + (block.type === "text" ? 0 : (block.text || "").length + (block.label || "").length + (block.placeholder || "").length), 0);
  let budget = Math.max(0, BOT_TEXT_LIMIT - fixed);
  const out = [];
  for (const block of blocks) {
    if (block.type !== "text") {
      out.push(block);
      continue;
    }
    if (budget <= 1) continue;
    const text = block.text.length > budget ? `${block.text.slice(0, budget - 1)}…` : block.text;
    budget -= text.length;
    out.push({ ...block, text });
  }
  return out;
}

function stripeDocument(value) {
  if (typeof value !== "string" || value.length > 1000) return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "stripe.com" || url.hostname.endsWith(".stripe.com")) ? url.href : null;
  } catch {
    return null;
  }
}

const SUBSCRIPTION_ID = /^[A-Za-z0-9_]{1,64}$/;

// A button that opens the buyer's Stripe customer portal through the bot, so it works from an old DM too.
function manageBlock(subscriptionId, locale) {
  if (typeof subscriptionId !== "string" || !SUBSCRIPTION_ID.test(subscriptionId)) return null;
  return {
    type: "action",
    text: tr(locale, "Change your payment method, see invoices or cancel."),
    label: tr(locale, "Manage subscription"),
    customId: `qp_sub:${subscriptionId}`,
  };
}

// The buyer's own receipt and invoice links, only ever rendered into a DM or an ephemeral reply.
function documentBlocks(theme, documents, locale) {
  if (!isPlain(documents)) return [];
  const receipt = stripeDocument(documents.receiptUrl);
  const invoice = stripeDocument(documents.invoicePdf);
  const links = [];
  if (receipt) links.push({ type: "link", text: tr(locale, "Your receipt for this payment."), label: tr(locale, "Receipt"), url: receipt, emoji: null });
  if (invoice) links.push({ type: "link", text: tr(locale, "Your invoice for this payment."), label: tr(locale, "Invoice (PDF)"), url: invoice, emoji: null });
  const manage = manageBlock(documents.subscriptionId, locale);
  if (manage) links.push(manage);
  return links.length ? [separator(theme), ...links] : [];
}

function renderBotMessage(kind, input, data = {}, now = Date.now()) {
  const locale = botLocale(data.locale ?? (input && typeof input === "object" ? input.locale : undefined));
  const theme = storedBotTheme(input) || copy(DEFAULT_BOT_THEME);
  const text = (key, values) => botText(theme, key, values, locale);
  const color = (key) => colorNumber(theme.colors[key]);
  const blocks = [];
  const tail = footerBlock(theme, now, locale);
  let accent = color("primary");

  if (kind === "shop") {
    accent = color("shop");
    if (theme.media.bannerUrl) blocks.push({ type: "banner", url: theme.media.bannerUrl });
    blocks.push(header(theme, text("shopTitle"), text("shopIntro"), true), separator(theme));
    if (data.listing) blocks.push({ type: "text", text: data.listing });
    if (data.notes) blocks.push({ type: "text", text: data.notes });
    blocks.push(separator(theme));
    if (data.code && data.hasMenu) blocks.push({ type: "text", text: text("codeNotice", { code: data.code }) });
    blocks.push(data.hasMenu ? { type: "select", placeholder: text("selectPlaceholder") } : { type: "text", text: text("soldOut") });
  } else if (kind === "empty") {
    accent = color("warning");
    blocks.push(header(theme, text("emptyTitle"), "", false), separator(theme), { type: "text", text: text("emptyBody") });
  } else if (kind === "closed") {
    accent = color("warning");
    blocks.push(header(theme, text("closedTitle"), "", false), separator(theme), { type: "text", text: data.reason || "" });
  } else if (kind === "checkout") {
    accent = color("checkout");
    blocks.push(header(theme, text("checkoutTitle"), "", true), separator(theme));
    blocks.push({ type: "link", text: text("checkoutBody"), label: text("payButton"), url: data.url || "https://quickpay.kotelek.dev", emoji: theme.style.payEmoji || null });
    blocks.push(separator(theme), { type: "text", text: `-# ${text("checkoutFooter")}` });
    if (data.legal) blocks.push({ type: "text", text: data.legal });
  } else if (kind === "complete") {
    accent = color("success");
    const body = data.dmSent === false ? tr(locale, "**{product}** is yours. Your DMs are closed, so run `/purchases` to see the details.", { product: data.product }) : text("completeBody", { product: data.product });
    blocks.push(header(theme, text("completeTitle"), "", false), separator(theme), { type: "text", text: body });
    blocks.push(...documentBlocks(theme, data.documents, locale));
  } else if (kind === "delivery") {
    accent = color("success");
    blocks.push(header(theme, text("deliveryTitle"), "", true), separator(theme), { type: "text", text: text("deliveryBody", { product: data.product }) });
    for (const extra of Array.isArray(data.extra) ? data.extra : []) {
      if (extra === "divider") blocks.push(separator(theme));
      else if (typeof extra === "string") blocks.push({ type: "text", text: extra });
    }
    blocks.push(...documentBlocks(theme, data.documents, locale));
    if (data.showFooter) blocks.push({ type: "text", text: `-# ${text("deliveryFooter")}` });
  } else if (kind === "purchases") {
    accent = color("purchases");
    blocks.push(header(theme, text("purchasesTitle"), "", false), separator(theme));
    blocks.push({ type: "text", text: data.body || text("purchasesEmpty") });
    if (data.note) blocks.push({ type: "text", text: data.note });
  } else if (kind === "expired" || kind === "canceled") {
    accent = color("error");
    const name = data.product ? `**${data.product}**` : tr(locale, "your order");
    const body =
      kind === "expired"
        ? [tr(locale, "The link for {name} timed out before it was paid, and nothing was charged.", { name }), tr(locale, "-# Run `/buy` again to get a fresh link.")]
        : [tr(locale, "Checkout for {name} was closed and nothing was charged.", { name }), tr(locale, "-# Run `/buy` again whenever you are ready.")];
    blocks.push(header(theme, text(kind === "expired" ? "expiredTitle" : "canceledTitle"), "", false), separator(theme), { type: "text", text: body[0] }, separator(theme), { type: "text", text: body[1] });
  } else if (kind === "error") {
    accent = color("error");
    blocks.push(header(theme, data.title || text("errorTitle"), "", false), separator(theme), { type: "text", text: data.body || tr(locale, "Try again in a moment.") });
  } else if (kind === "info") {
    accent = color("info");
    blocks.push(header(theme, data.title || "quickpay", "", false), separator(theme));
    for (const line of Array.isArray(data.lines) ? data.lines : []) {
      if (line === "divider") blocks.push(separator(theme));
      else if (line && typeof line === "object" && line.type === "link") blocks.push({ type: "link", text: line.text, label: line.label, url: line.url, emoji: null });
      else if (line && typeof line === "object" && line.type === "action") blocks.push(line);
      else if (typeof line === "string") blocks.push({ type: "text", text: line });
    }
  } else {
    throw new TypeError(`unknown bot message kind ${kind}`);
  }

  if (tail) blocks.push(tail);
  return { color: accent, blocks: fit(blocks.filter((block) => block && (block.type !== "text" || block.text))) };
}

function publicBotTheme(value) {
  return storedBotTheme(value);
}

function sanitizeBotVariants(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const item of list.slice(0, BOT_MAX_VARIANTS)) {
    if (!isPlain(item) || typeof item.id !== "string" || !/^v_[a-z0-9]{8,24}$/.test(item.id)) continue;
    const name = cleanBotText(item.name, 40).replace(/\n/g, " ");
    const theme = storedBotTheme(item.theme);
    if (name && theme) out.push({ id: item.id, name, theme });
  }
  return out;
}

module.exports = {
  BOT_THEME_VERSION,
  BOT_MAX_VARIANTS,
  BOT_TEXT_LIMIT,
  BOT_COLOR_KEYS,
  BOT_COLOR_LABELS,
  BOT_TEXTS,
  BOT_OPTIONS,
  BOT_PRESETS,
  DEFAULT_BOT_THEME,
  botPreset,
  cleanBotText,
  botImageUrl,
  sanitizeBotTheme,
  storedBotTheme,
  botText,
  colorNumber,
  manageBlock,
  renderBotMessage,
  publicBotTheme,
  sanitizeBotVariants,
};
