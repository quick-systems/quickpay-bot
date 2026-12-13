"use strict";

const fs = require("node:fs");
const path = require("node:path");

const {
  Client,
  GatewayIntentBits,
  Events,
  InteractionContextType,
  REST,
  Routes,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  MessageFlags,
  ModalBuilder,
  LabelBuilder,
  TextInputBuilder,
  TextInputStyle,
  PermissionFlagsBits,
} = require("discord.js");

const { ConfigError, ROOT, loadConfig } = require("./config");

const VERSION = require("../package.json").version;

// Shown at start so the host console proves which commit the auto-update pulled.
function gitCommit() {
  try {
    const gitDir = path.join(__dirname, "..", ".git");
    const head = fs.readFileSync(path.join(gitDir, "HEAD"), "utf8").trim();
    if (!head.startsWith("ref: ")) return head.slice(0, 7);
    const ref = head.slice(5);
    const loose = path.join(gitDir, ref);
    if (fs.existsSync(loose)) return fs.readFileSync(loose, "utf8").trim().slice(0, 7);
    const packed = fs.readFileSync(path.join(gitDir, "packed-refs"), "utf8");
    const line = packed.split("\n").find((entry) => entry.endsWith(` ${ref}`));
    return line ? line.slice(0, 7) : "unknown";
  } catch {
    return "unknown";
  }
}
const { LockError, acquireLock } = require("./lock");
const { createLifecycle } = require("./lifecycle");
const { startHealthServer } = require("./health");
const { createRemovalQueue } = require("./removals");
const { divider, ephemeral, errorPanel, fromRender, linkSection, message, panel } = require("./ui");
const { manageBlock, renderBotMessage } = require("./theme");
const { createThemeCache } = require("./theme-cache");
const { channelOverwriteBits, describeError } = require("./safety");
const { createGrantMemory } = require("./grants");
const { createNoticeLog } = require("./notices");
const { RETRY_MIN_MS, botMember, createDeliveryLoop } = require("./delivery");
const { buildShop, money, parseTipChoice, purchasesBody, buyerLegalNotice, subscriptionLine } = require("./format");
const { discordLocalizations, localeFromDiscord, tr, trKnown } = require("./i18n");

const POLL_MS = 15_000;
const ROLE_SYNC_DEBOUNCE_MS = 5_000;
const ROLE_SYNC_STAGGER_MS = 1_000;
const SUBSCRIPTIONS_SHOWN = 6;

const commands = [
  new SlashCommandBuilder()
    .setName("buy")
    .setDescription("Buy a product from this server")
    .setDescriptionLocalizations(discordLocalizations("Buy a product from this server"))
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName("code")
        .setDescription("Discount code (optional)")
        .setDescriptionLocalizations(discordLocalizations("Discount code (optional)"))
        .setRequired(false)
    ),
  new SlashCommandBuilder()
    .setName("purchases")
    .setDescription("See what you bought in this server")
    .setDescriptionLocalizations(discordLocalizations("See what you bought in this server"))
    .setContexts(InteractionContextType.Guild),
  new SlashCommandBuilder()
    .setName("subscriptions")
    .setDescription("See and manage your subscriptions in this server")
    .setDescriptionLocalizations(discordLocalizations("See and manage your subscriptions in this server"))
    .setContexts(InteractionContextType.Guild),
  new SlashCommandBuilder()
    .setName("help")
    .setDescription("Learn how quickpay works")
    .setDescriptionLocalizations(discordLocalizations("Learn how quickpay works")),
  new SlashCommandBuilder()
    .setName("dashboard")
    .setDescription("Get your quickpay dashboard link")
    .setDescriptionLocalizations(discordLocalizations("Get your quickpay dashboard link")),
].map((c) => c.toJSON());

let client = null;
let api = null;
let themes = null;
let DASH_URL = null;
let releaseRetries = () => {};
let rememberCheckout = () => {};
let track = (promise) => promise;
let shuttingDown = () => false;

const roleFingerprints = new Map();
const lastRelease = new Map();
const roleSyncTimers = new Map();

const wait = (ms) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    timer.unref();
  });

function discordClient() {
  return new Client({ intents: [GatewayIntentBits.Guilds], allowedMentions: { parse: [] } });
}

async function registerCommands(token, appId) {
  const rest = new REST({ version: "10" }).setToken(token);
  await rest.put(Routes.applicationCommands(appId), { body: commands });
}

function roleSnapshot(role) {
  return {
    id: role.id,
    name: role.name,
    color: role.colors?.primaryColor ?? role.color ?? 0,
    position: role.position,
    managed: role.managed,
    permissions: role.permissions.bitfield.toString(),
    channel_permissions: channelOverwriteBits(role.guild, role.id).toString(),
  };
}

function roleFingerprint(guild, me) {
  return JSON.stringify({
    bot: me ? me.roles.highest.position : null,
    manage: me ? me.permissions.has(PermissionFlagsBits.ManageRoles) : null,
    roles: [...guild.roles.cache.values()]
      .map((role) => [
        role.id,
        role.position,
        role.managed,
        role.permissions.bitfield.toString(),
        channelOverwriteBits(guild, role.id).toString(),
      ])
      .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)),
  });
}

function releaseIfChanged(guild, me) {
  const fingerprint = roleFingerprint(guild, me);
  if (roleFingerprints.get(guild.id) === fingerprint) return;
  if (Date.now() - (lastRelease.get(guild.id) ?? 0) < RETRY_MIN_MS) return;
  roleFingerprints.set(guild.id, fingerprint);
  lastRelease.set(guild.id, Date.now());
  releaseRetries(guild.id);
}

async function syncRoles(guild) {
  try {
    const me = await botMember(guild).catch(() => null);
    const res = await api("/api/bot/guild/roles", {
      method: "POST",
      body: {
        guild_id: guild.id,
        name: guild.name,
        roles: [...guild.roles.cache.values()].map(roleSnapshot),
        bot_position: me ? me.roles.highest.position : null,
      },
    });
    if (res.error) {
      console.error(`role sync failed for guild ${guild.id}:`, res.message);
      return;
    }
    releaseIfChanged(guild, me);
  } catch (error) {
    console.error(`role sync failed for guild ${guild.id}:`, error?.message || error);
  }
}

function queueRoleSync(guildId) {
  if (shuttingDown()) return;
  clearTimeout(roleSyncTimers.get(guildId));
  roleSyncTimers.set(
    guildId,
    setTimeout(() => {
      roleSyncTimers.delete(guildId);
      const guild = client.guilds.cache.get(guildId);
      if (guild && !shuttingDown()) track(syncRoles(guild));
    }, ROLE_SYNC_DEBOUNCE_MS)
  );
}

async function syncAllRoles() {
  for (const guild of client.guilds.cache.values()) {
    if (shuttingDown()) return;
    await syncRoles(guild);
    await wait(ROLE_SYNC_STAGGER_MS);
  }
}

async function syncGuild(guildId, fields, label) {
  const res = await api("/api/bot/guild", {
    method: "POST",
    body: { guild_id: guildId, ...fields },
  });
  if (res.error) console.error(`${label} sync failed:`, res.message);
}

function wireGuildEvents() {
  client.on(Events.GuildCreate, (guild) =>
    track(
      (async () => {
        await syncGuild(guild.id, { name: guild.name, added: true }, "guild add");
        await syncRoles(guild);
      })()
    )
  );

  client.on(Events.GuildDelete, (guild) => {
    clearTimeout(roleSyncTimers.get(guild.id));
    roleSyncTimers.delete(guild.id);
    roleFingerprints.delete(guild.id);
    lastRelease.delete(guild.id);
    track(syncGuild(guild.id, { added: false }, "guild remove"));
  });

  client.on(Events.GuildRoleCreate, (role) => queueRoleSync(role.guild.id));
  client.on(Events.GuildRoleUpdate, (_old, role) => queueRoleSync(role.guild.id));
  client.on(Events.GuildRoleDelete, (role) => queueRoleSync(role.guild.id));
  client.on(Events.ChannelCreate, (channel) => channel.guild && queueRoleSync(channel.guild.id));
  client.on(Events.ChannelUpdate, (_old, channel) => channel.guild && queueRoleSync(channel.guild.id));
  client.on(Events.ChannelDelete, (channel) => channel.guild && queueRoleSync(channel.guild.id));
  client.on(Events.GuildMemberUpdate, (_old, member) => {
    if (member.id === client.user?.id) queueRoleSync(member.guild.id);
  });

  client.on(Events.InteractionCreate, (interaction) => track(handleInteraction(interaction)));
}

async function localeFor(interaction) {
  if (interaction.guildId && themes) {
    const theme = await themes.get(interaction.guildId).catch(() => null);
    if (theme?.locale) return theme.locale;
  }
  return localeFromDiscord(interaction.locale);
}

async function handleInteraction(interaction) {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "help") return await help(interaction);
      if (interaction.commandName === "dashboard") return await dashboard(interaction);
      if (interaction.commandName === "buy") return await buy(interaction);
      if (interaction.commandName === "purchases") return await purchases(interaction);
      if (interaction.commandName === "subscriptions") return await subscriptions(interaction);
    } else if (interaction.isStringSelectMenu() && interaction.customId.startsWith("qp_buy")) {
      return await handleBuySelect(interaction);
    } else if (interaction.isButton() && interaction.customId.startsWith("qp_sub:")) {
      return await manageSubscription(interaction);
    } else if (interaction.isModalSubmit() && interaction.customId.startsWith("qp_tip:")) {
      return await handleTipForm(interaction);
    }
  } catch (error) {
    console.error("interaction error:", describeError(error));
    if (!interaction.isRepliable()) return;
    const locale = await localeFor(interaction).catch(() => "en");
    const payload = message(errorPanel(tr(locale, "Something went wrong. Try again in a moment."), tr(locale, "Something went wrong")));
    const respond =
      interaction.replied || interaction.deferred
        ? interaction.editReply(payload)
        : interaction.reply({ ...payload, flags: payload.flags | MessageFlags.Ephemeral });
    respond.catch(() => {});
  }
}

async function help(interaction) {
  const locale = await localeFor(interaction);
  await interaction.reply(
    message(
      panel([
        `## ${tr(locale, "How quickpay works")}`,
        divider(),
        tr(locale, "quickpay turns this server into a shop. Sellers connect their own Stripe account, so payments go straight to them. quickpay never holds the money."),
        divider(),
        `### ${tr(locale, "Commands")}\n` +
          `**\`/buy\`**: ${tr(locale, "browse and buy what this server sells")}\n` +
          `**\`/purchases\`**: ${tr(locale, "see what you bought here, including your codes")}\n` +
          `**\`/subscriptions\`**: ${tr(locale, "see and manage your subscriptions")}\n` +
          `**\`/dashboard\`**: ${tr(locale, "manage your products, codes and payouts")}`,
        divider(),
        tr(locale, "-# Free to start, with a small fee per sale. Pro lowers the fee and Network removes it."),
      ])
    )
  );
}

async function dashboard(interaction) {
  const locale = await localeFor(interaction);
  await interaction.reply(
    ephemeral(
      panel([
        `## ${tr(locale, "Your dashboard")}`,
        divider(),
        linkSection(tr(locale, "Products, discount codes, sales and payouts all live here."), {
          label: tr(locale, "Open dashboard"),
          url: DASH_URL,
        }),
      ])
    )
  );
}

const SELLER_STATUS = {
  no_owner:
    "This server's shop is not linked to a seller account yet. The Discord server owner can link one in the quickpay dashboard.",
  no_stripe:
    "This server's seller has not connected Stripe yet, so nothing can be sold here. Only the account that receives payments can fix it.",
  stripe_incomplete:
    "This server's seller still has to finish Stripe setup before anything can be sold. Only the account that receives payments can finish it.",
};

async function buy(interaction) {
  if (!interaction.inGuild()) {
    const locale = localeFromDiscord(interaction.locale);
    return interaction.reply(ephemeral(errorPanel(tr(locale, "Run `/buy` inside a server."), tr(locale, "Something went wrong"))));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const code = (interaction.options.getString("code") || "").trim().toUpperCase().slice(0, 80);

  const data = await api(`/api/bot/products?guild_id=${encodeURIComponent(interaction.guildId)}`);
  if (data && !data.error && "theme" in data) themes.remember(interaction.guildId, data.theme, data.locale);
  const theme = await themes.get(interaction.guildId);
  const locale = theme.locale;
  const themed = (kind, values, options) => message(fromRender(renderBotMessage(kind, theme, values), options));
  if (data.error || !Array.isArray(data.products)) {
    return interaction.editReply(themed("error", { body: tr(locale, "Couldn't load products. Try again in a moment.") }));
  }
  if (!data.can_sell) {
    const reason = tr(locale, SELLER_STATUS[data.status] ?? "This server cannot take payments yet, so nothing can be sold here.");
    return interaction.editReply(themed("closed", { reason }));
  }
  if (!data.products.length) {
    return interaction.editReply(themed("empty"));
  }

  const shop = buildShop(data.products, { locale });

  const menu = shop.options.length
    ? new StringSelectMenuBuilder()
        .setCustomId(`qp_buy:${code}`)
        .addOptions(
          shop.options.map((option) =>
            new StringSelectMenuOptionBuilder()
              .setLabel(option.label.slice(0, 100))
              .setDescription(option.description)
              .setValue(option.value)
          )
        )
    : null;

  const notes = [
    shop.hiddenCount ? tr(locale, "-# {count} more did not fit in this list.", { count: shop.hiddenCount }) : null,
    shop.overflow ? tr(locale, "-# Only the first {count} products on sale fit in the menu.", { count: shop.selectable.length }) : null,
  ].filter(Boolean);

  await interaction.editReply(
    themed("shop", { listing: shop.listing, notes: notes.join("\n"), code, hasMenu: Boolean(menu) }, { menu })
  );
}

async function handleBuySelect(interaction) {
  const tip = parseTipChoice(interaction.values[0]);
  if (tip) return showTipForm(interaction, tip);

  await interaction.deferUpdate();

  const code = interaction.customId.slice("qp_buy:".length) || "";
  const [productId, interval] = String(interaction.values[0] ?? "").split(":");
  const data = await api("/api/bot/checkout", {
    method: "POST",
    body: {
      guild_id: interaction.guildId,
      product_id: productId,
      interval: interval === "year" ? "year" : "month",
      buyer: interaction.user.tag,
      discord_user_id: interaction.user.id,
      code,
    },
  });

  await replyWithCheckout(interaction, data);
}

async function showTipForm(interaction, tip) {
  const locale = await localeFor(interaction);
  const option = interaction.component?.options?.find((entry) => entry.value === interaction.values[0]);
  const field = (id, style, max, required) => new TextInputBuilder().setCustomId(id).setStyle(style).setMaxLength(max).setRequired(required);
  const modal = new ModalBuilder()
    .setCustomId(`qp_tip:${tip.id}`)
    .setTitle(String(option?.label || tr(locale, "Shop")).slice(0, 45))
    .addLabelComponents(
      new LabelBuilder()
        .setLabel(tr(locale, "Amount in {currency}", { currency: tip.currency }))
        .setDescription(tr(locale, "From {min} to {max}", { min: money(tip.min, tip.currency), max: money(tip.max, tip.currency) }).slice(0, 100))
        .setTextInputComponent(field("amount", TextInputStyle.Short, 12, true).setPlaceholder(money(tip.min, tip.currency).split(" ")[0])),
      new LabelBuilder()
        .setLabel(tr(locale, "Your name (optional)"))
        .setDescription(tr(locale, "Shown publicly. Leave it empty to stay anonymous.").slice(0, 100))
        .setTextInputComponent(field("name", TextInputStyle.Short, 32, false)),
      new LabelBuilder()
        .setLabel(tr(locale, "Message (optional)"))
        .setDescription(tr(locale, "Shown publicly with your tip.").slice(0, 100))
        .setTextInputComponent(field("message", TextInputStyle.Paragraph, 200, false))
    );
  await interaction.showModal(modal);
}

async function handleTipForm(interaction) {
  if (interaction.isFromMessage()) await interaction.deferUpdate();
  else await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const value = (id) => {
    try {
      return interaction.fields.getTextInputValue(id) ?? "";
    } catch {
      return "";
    }
  };
  const data = await api("/api/bot/checkout", {
    method: "POST",
    body: {
      guild_id: interaction.guildId,
      product_id: interaction.customId.slice("qp_tip:".length),
      buyer: interaction.user.tag,
      discord_user_id: interaction.user.id,
      amount: value("amount").trim(),
      tip_name: value("name"),
      tip_message: value("message"),
    },
  });

  await replyWithCheckout(interaction, data);
}

async function replyWithCheckout(interaction, data) {
  const theme = await themes.get(interaction.guildId);
  const locale = theme.locale;
  const themed = (kind, values) => message(fromRender(renderBotMessage(kind, theme, values)));
  if (data.error || !data.url) {
    const expected = [404, 409, 422, 429].includes(data.status);
    return interaction.editReply(
      expected
        ? themed("error", { title: tr(locale, "Can't buy this right now"), body: data.message ? trKnown(locale, data.message) : tr(locale, "Couldn't start checkout.") })
        : themed("error", { body: tr(locale, "Couldn't start checkout. Try again in a moment.") })
    );
  }

  await interaction.editReply(themed("checkout", { url: data.url, legal: buyerLegalNotice(data.legal, locale) }));

  rememberCheckout(interaction, typeof data.pay_link_id === "string" ? data.pay_link_id : null);
}

async function purchases(interaction) {
  if (!interaction.inGuild()) {
    const locale = localeFromDiscord(interaction.locale);
    return interaction.reply(ephemeral(errorPanel(tr(locale, "Run `/purchases` inside a server."), tr(locale, "Something went wrong"))));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const query = `guild_id=${encodeURIComponent(interaction.guildId)}&user_id=${encodeURIComponent(interaction.user.id)}`;
  const data = await api(`/api/bot/purchases?${query}`);
  const theme = await themes.get(interaction.guildId);
  const locale = theme.locale;
  const themed = (kind, values) => message(fromRender(renderBotMessage(kind, theme, values)));
  if (data.error || !Array.isArray(data.purchases)) {
    return interaction.editReply(themed("error", { body: tr(locale, "Couldn't load your purchases. Try again in a moment.") }));
  }

  if (!data.purchases.length) {
    return interaction.editReply(themed("purchases", {}));
  }

  const { body, shown } = purchasesBody(data.purchases, { locale });

  await interaction.editReply(
    themed("purchases", {
      body,
      note:
        shown >= 15 || shown < data.purchases.length
          ? tr(locale, "-# Showing your latest {count} purchases in this server.", { count: shown })
          : null,
    })
  );
}

async function subscriptions(interaction) {
  if (!interaction.inGuild()) {
    const locale = localeFromDiscord(interaction.locale);
    return interaction.reply(ephemeral(errorPanel(tr(locale, "Run `/subscriptions` inside a server."), tr(locale, "Something went wrong"))));
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const query = `guild_id=${encodeURIComponent(interaction.guildId)}&user_id=${encodeURIComponent(interaction.user.id)}`;
  const data = await api(`/api/bot/subscriptions?${query}`);
  const theme = await themes.get(interaction.guildId);
  const locale = theme.locale;
  const themed = (kind, values) => message(fromRender(renderBotMessage(kind, theme, values)));
  if (data.error || !Array.isArray(data.subscriptions)) {
    return interaction.editReply(themed("error", { body: tr(locale, "Couldn't load your subscriptions. Try again in a moment.") }));
  }

  const title = tr(locale, "Your subscriptions");
  if (!data.subscriptions.length) {
    return interaction.editReply(themed("info", { title, lines: [tr(locale, "You have no subscriptions in this server. Use /buy to see what is on sale.")] }));
  }
  const lines = [];
  for (const subscription of data.subscriptions.slice(0, SUBSCRIPTIONS_SHOWN)) {
    if (lines.length) lines.push("divider");
    const text = subscriptionLine(subscription, locale);
    const manage = subscription.manageable ? manageBlock(subscription.id, locale) : null;
    lines.push(manage ? { ...manage, text } : text);
  }
  await interaction.editReply(themed("info", { title, lines }));
}

async function manageSubscription(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const data = await api("/api/bot/subscriptions/portal", {
    method: "POST",
    body: { subscription_id: interaction.customId.slice("qp_sub:".length), discord_user_id: interaction.user.id },
  });
  const guildId = interaction.guildId ?? (typeof data.guild_id === "string" ? data.guild_id : null);
  const theme = guildId ? await themes.get(guildId).catch(() => null) : null;
  const locale = theme?.locale ?? localeFromDiscord(interaction.locale);
  const themed = (kind, values) => message(fromRender(renderBotMessage(kind, theme ?? { locale }, { locale, ...values })));
  if (data.error || typeof data.url !== "string") {
    const expected = [404, 429].includes(data.status) && data.message;
    return interaction.editReply(
      themed("error", { body: expected ? trKnown(locale, data.message) : tr(locale, "Couldn't open the subscription settings. Try again in a moment.") })
    );
  }
  await interaction.editReply(
    themed("info", {
      title: tr(locale, "Manage subscription"),
      lines: [
        { type: "link", text: tr(locale, "Change your payment method, see invoices or cancel."), label: tr(locale, "Open Stripe"), url: data.url },
        tr(locale, "-# This link works for a few minutes."),
      ],
    })
  );
}

function wireGateway(lifecycle, health) {
  client.on(Events.ShardReady, (id) => {
    health.ready = true;
    console.log(`gateway shard ${id} ready`);
  });
  client.on(Events.ShardResume, (id, replayed) => {
    health.ready = true;
    console.log(`gateway shard ${id} resumed (${replayed} events replayed)`);
  });
  client.on(Events.ShardDisconnect, (event, id) => {
    health.ready = false;
    console.warn(`gateway shard ${id} disconnected (close code ${event?.code ?? "unknown"})`);
  });
  client.on(Events.ShardReconnecting, (id) => {
    health.ready = false;
    console.warn(`gateway shard ${id} reconnecting`);
  });
  client.on(Events.ShardError, (error, id) => {
    console.error(`gateway shard ${id} error:`, describeError(error));
  });
  client.on(Events.Error, (error) => console.error("discord client error:", describeError(error)));
  client.on(Events.Warn, (warning) => console.warn("discord client warning:", String(warning).slice(0, 300)));
  client.on(Events.Invalidated, () => {
    health.ready = false;
    console.error("the Discord session was invalidated and cannot be resumed");
    lifecycle.shutdown(1, "Discord session invalidated");
  });
}

function fail(message, exit) {
  console.error(`quickpay-bot cannot start: ${message}`);
  exit(1);
  return null;
}

async function start({
  env = process.env,
  proc = process,
  exit = (code) => process.exit(code),
  createClient = discordClient,
  register = registerCommands,
  apiOverride = null,
} = {}) {
  console.log(`[start 1/6] quickpay-bot ${VERSION} (commit ${gitCommit()}) on Node ${process.version}, pid ${process.pid}, working directory ${process.cwd()}`);
  let config;
  try {
    config = loadConfig(env);
  } catch (error) {
    if (error instanceof ConfigError) return fail(error.message, exit);
    throw error;
  }

  console.log(`[start 2/6] configuration ok, quickpay API ${new URL(config.apiUrl).origin}, data directory ${config.dataDir}`);

  const lifecycle = createLifecycle({ timeoutMs: config.shutdownTimeoutMs, exit });
  lifecycle.installSignalHandlers(proc);

  let lock;
  try {
    lock = acquireLock(config.lockFile, {
      onLost: (reason) => {
        console.error(`lost the single instance lock: ${reason}`);
        lifecycle.shutdown(1, "lock lost");
      },
    });
  } catch (error) {
    if (error instanceof LockError) return fail(error.message, exit);
    throw error;
  }
  proc.on("exit", () => lock.release());
  console.log(`[start 3/6] single instance lock ${config.lockFile} held by pid ${lock.info.pid} on ${lock.info.hostname}`);

  track = lifecycle.track;
  shuttingDown = () => lifecycle.stopping;

  const quickpay = apiOverride
    ? { api: apiOverride, BASE: config.apiUrl }
    : require("./api").createApi({ baseUrl: config.apiUrl, secret: config.secret });
  api = quickpay.api;
  themes = createThemeCache({ api });
  DASH_URL = quickpay.BASE + "/dash";

  const grantMemory = createGrantMemory(config.grantFile);
  const noticeLog = createNoticeLog(config.noticeFile);
  const removalQueue = createRemovalQueue(config.removalFile);
  console.log(`[start 4/6] state ready: ${config.grantFile}, ${config.noticeFile}, ${config.removalFile}`);

  client = createClient();
  const loop = createDeliveryLoop({ client, api, grantMemory, noticeLog, removalQueue, themes });
  releaseRetries = loop.releaseRetries;
  rememberCheckout = loop.rememberCheckout;

  const health = { ready: false };
  let pollTimer = null;
  let healthServer = null;

  wireGuildEvents();
  wireGateway(lifecycle, health);

  client.once(Events.ClientReady, (c) =>
    track(
      (async () => {
        health.ready = true;
        console.log(`[start 6/6] Logged in as ${c.user.tag} (application ${c.application.id}), polling quickpay`);
        console.log(`Set DISCORD_BOT_CLIENT_ID=${c.application.id} in quickpay so invites add THIS bot.`);
        try {
          await register(config.token, c.application.id);
          console.log(`Registered ${commands.length} slash command(s).`);
        } catch (error) {
          console.error("Command registration failed:", describeError(error));
        }
        if (lifecycle.stopping) return;
        c.user.setActivity("your server shop");

        track(loop.deliverPending());
        pollTimer = setInterval(() => track(loop.deliverPending()), POLL_MS);

        await syncAllRoles();
      })()
    )
  );

  lifecycle.onStop("stop polling", () => {
    clearInterval(pollTimer);
    for (const timer of roleSyncTimers.values()) clearTimeout(timer);
    roleSyncTimers.clear();
    return track(loop.stop());
  });
  lifecycle.onFinal("flush state", () => {
    noticeLog.flush();
    removalQueue.flush();
  });
  lifecycle.onFinal("close Discord connection", () => client.destroy());
  lifecycle.onFinal("close health server", () => healthServer?.close());
  lifecycle.onFinal("release lock", () => lock.release());

  if (config.healthPort) {
    try {
      healthServer = await startHealthServer({
        port: config.healthPort,
        host: config.healthHost,
        status: () => ({ ready: health.ready, lastPollAt: loop.status().lastPollAt, stopping: lifecycle.stopping }),
      });
      console.log(`health check listening on ${config.healthHost}:${healthServer.port}/health`);
    } catch (error) {
      console.error(`could not start the health check on port ${config.healthPort}:`, error?.message || error);
      lifecycle.shutdown(1, "health server failed");
      return null;
    }
  }

  console.log("[start 5/6] logging in to Discord");
  client.login(config.token).catch((error) => {
    console.error("Discord login failed:", describeError(error));
    lifecycle.shutdown(1, "Discord login failed");
  });

  return { config, lifecycle, lock, loop, health };
}

module.exports = { start, commands };

function launchedDirectly(entry = process.argv[1], mainModule = require.main) {
  if (mainModule === module) return true;
  if (!entry) return false;
  try {
    return fs.realpathSync(path.resolve(entry)) === fs.realpathSync(__filename);
  } catch {
    return false;
  }
}

function run() {
  require("dotenv").config({ path: path.join(ROOT, ".env") });
  return start().catch((error) => {
    console.error("quickpay-bot crashed while starting:", describeError(error));
    process.exit(1);
  });
}

module.exports.launchedDirectly = launchedDirectly;
module.exports.run = run;

if (launchedDirectly()) run();
