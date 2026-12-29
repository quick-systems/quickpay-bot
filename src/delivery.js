"use strict";

const { PermissionFlagsBits } = require("discord.js");

const { divider, fromRender, message, panel } = require("./ui");
const { DEFAULT_BOT_THEME, renderBotMessage } = require("./theme");
const { channelOverwriteBits, describeError, roleProblem } = require("./safety");
const { DIVIDER, deliveryBlocks, noticeBlocks, revocationBlocks } = require("./format");
const { createOutbox } = require("./outbox");
const { createRemovalQueue } = require("./removals");

const DISCORD = {
  UNKNOWN_GUILD: 10004,
  UNKNOWN_MEMBER: 10007,
  UNKNOWN_ROLE: 10011,
  UNKNOWN_USER: 10013,
  MISSING_ACCESS: 50001,
  CANNOT_DM: 50007,
  MISSING_PERMISSIONS: 50013,
};

const RETRY_MIN_MS = 60_000;
const RETRY_MAX_MS = 15 * 60_000;
const AWAIT_MAX_MS = 60 * 60_000;
const NOTICES_PER_POLL = 20;
const MESSAGES_PER_POLL = 10;
const STATE_WARN_MS = 10 * 60_000;
const ORPHAN_GIVE_UP_MS = 7 * 24 * 60 * 60_000;
const DISPUTE_HOLDS = ["disputed", "dispute_lost"];
const BUYER_MISSING = "The buyer is not in the server.";
const DMS_CLOSED = "The user does not accept DMs from the bot.";

function isCode(error, ...codes) {
  return codes.includes(error?.code);
}

async function fetchMember(guild, userId) {
  try {
    return await guild.members.fetch({ user: userId, force: true });
  } catch (error) {
    if (isCode(error, DISCORD.UNKNOWN_MEMBER, DISCORD.UNKNOWN_USER)) return null;
    throw error;
  }
}

async function fetchRole(guild, roleId) {
  return guild.roles.cache.get(roleId) ?? (await guild.roles.fetch(roleId));
}

async function botMember(guild) {
  return guild.members.me ?? (await guild.members.fetchMe());
}

function toPanel(blocks, options) {
  return panel(
    blocks.map((block) => (block === DIVIDER ? divider() : block)),
    options
  );
}

function transientStatus(status) {
  return status === 0 || status === 429 || status >= 500;
}

function buyerKey(userId) {
  return `user:${userId}`;
}

function revocationReason(r) {
  if (r.dispute_lost) return "dispute lost";
  if (r.refunded) return "refunded";
  if (r.subscription === "payment_failed") return "subscription payment failed";
  return r.subscription === "ended" ? "subscription ended" : "expired";
}

const LOST_LINE = "-# Lost this message? Run /purchases in the server to see it again.";

function themedDelivery(theme, product, blocks, documents = null) {
  const extra = blocks.slice(3).filter((block) => block !== LOST_LINE).map((block) => (block === DIVIDER ? "divider" : block));
  return renderBotMessage("delivery", theme, { product, extra, showFooter: blocks.includes(LOST_LINE), documents });
}

const documentUrl = (value) => (typeof value === "string" && value ? value : null);

const subscriptionOf = (d) => (d?.subscription && typeof d.subscription.id === "string" ? d.subscription : null);

// A subscription purchase also gets a button that opens the buyer's Stripe customer portal.
function withManage(documents, subscription) {
  if (!subscription) return documents;
  return { ...(documents ?? {}), subscriptionId: subscription.id };
}

function createDeliveryLoop({ client, api, grantMemory, noticeLog, removalQueue = createRemovalQueue(null), outbox = createOutbox(null), themes = null }) {
  const themeFor = async (guildId) => (themes && guildId ? themes.get(guildId).catch(() => DEFAULT_BOT_THEME) : DEFAULT_BOT_THEME);
  const pendingInteractions = new Map();
  const awaitingCompletion = new Map();
  const deliveryRetry = new Map();
  const revocationRetry = new Map();
  const noticeRetry = new Map();

  let backoffUntil = 0;
  let ticking = null;
  let stopping = false;
  let lastPollAt = null;
  let stateWarnedAt = 0;

  function rememberCheckout(interaction, payLinkId) {
    for (const [key, value] of pendingInteractions) {
      if (value.interaction.message?.id && value.interaction.message.id === interaction.message?.id) {
        pendingInteractions.delete(key);
      }
    }
    const key = payLinkId || buyerKey(interaction.user.id);
    pendingInteractions.set(key, { interaction, at: Date.now(), guildId: interaction.guildId ?? null });
  }

  function pendingKey(payLinkId, userId, guildId = null) {
    if (payLinkId && pendingInteractions.has(payLinkId)) return payLinkId;
    const key = buyerKey(userId);
    const entry = pendingInteractions.get(key);
    if (!entry || (guildId && entry.guildId && entry.guildId !== guildId)) return null;
    return key;
  }

  function deferRetry(map, id, guildId, kind = "other") {
    const previous = map.get(id);
    const delay = previous ? Math.min(previous.delay * 2, RETRY_MAX_MS) : RETRY_MIN_MS;
    map.set(id, { at: Date.now() + delay, delay, guildId, kind });
  }

  function isDeferred(map, id) {
    const entry = map.get(id);
    return Boolean(entry && entry.at > Date.now());
  }

  function releaseRetries(guildId) {
    for (const map of [deliveryRetry, revocationRetry]) {
      for (const [saleId, entry] of map) {
        if (entry.guildId === guildId && entry.kind !== "member") map.delete(saleId);
      }
    }
    removalQueue.release(guildId);
  }

  async function fetchGuild(guildId) {
    try {
      return await client.guilds.fetch(guildId);
    } catch (error) {
      if (isCode(error, DISCORD.UNKNOWN_GUILD, DISCORD.MISSING_ACCESS)) return null;
      throw error;
    }
  }

  async function sendDm(userId, payload) {
    try {
      const user = await client.users.fetch(userId);
      await user.send(payload);
      return true;
    } catch (error) {
      if (isCode(error, DISCORD.CANNOT_DM)) return false;
      throw error;
    }
  }

  function preGrantState(d, member, role) {
    if (d.role_granted === true) return false;
    if (!member.roles.cache.has(role.id)) return false;
    return !grantMemory.grantedFor(d.guild_id, d.discord_user_id, role.id, d.sale_id);
  }

  async function grantRole(d) {
    const guild = await fetchGuild(d.guild_id);
    if (!guild) {
      return { refused: "The bot is not in the server anymore. Invite it again from the dashboard." };
    }

    const me = await botMember(guild);
    if (!me.permissions.has(PermissionFlagsBits.ManageRoles)) {
      return { refused: "The bot is missing the Manage Roles permission in this server." };
    }

    const role = await fetchRole(guild, d.grant_role_id);
    const problem = roleProblem(role, me.roles.highest.position, guild.id, channelOverwriteBits(guild, role?.id));
    if (problem) return { refused: problem };

    const member = await fetchMember(guild, d.discord_user_id);
    if (!member) return { refused: BUYER_MISSING };

    const owner = { guildId: d.guild_id, userId: d.discord_user_id, roleId: role.id };
    let alreadyHad = grantMemory.get(d.sale_id);
    if (alreadyHad === undefined) {
      alreadyHad = preGrantState(d, member, role);
      if (!grantMemory.remember(d.sale_id, alreadyHad, owner)) throw new Error("could not save delivery state");
    }
    const missing = !member.roles.cache.has(role.id);
    if (alreadyHad && (missing || d.role_granted === true)) {
      alreadyHad = false;
      if (!grantMemory.overwrite(d.sale_id, false, owner)) throw new Error("could not save delivery state");
    }
    let added = false;
    if (missing) {
      try {
        await member.roles.add(role, `quickpay sale ${d.sale_id}`);
        added = true;
        if (!grantMemory.markAdded(d.sale_id)) console.error(`could not save that the role for sale ${d.sale_id} was added`);
      } catch (error) {
        if (isCode(error, DISCORD.MISSING_PERMISSIONS, DISCORD.MISSING_ACCESS)) {
          return {
            refused:
              "Discord refused to add the role. Check that the quickpay role sits above it and has Manage Roles.",
          };
        }
        if (isCode(error, DISCORD.UNKNOWN_ROLE)) return { refused: "The role no longer exists in the server." };
        if (isCode(error, DISCORD.UNKNOWN_MEMBER)) return { refused: BUYER_MISSING };
        throw error;
      }
    }

    return { guild, alreadyHad, added };
  }

  // The buyer's receipt and invoice links. Only ever shown in their DM or ephemeral reply; any failure means no links.
  async function purchaseDocuments(saleId) {
    const res = await api(`/api/bot/deliveries/documents?sale_id=${encodeURIComponent(saleId)}`);
    if (!res || res.error) return null;
    const documents = { receiptUrl: documentUrl(res.receipt_url), invoicePdf: documentUrl(res.invoice_pdf) };
    return documents.receiptUrl || documents.invoicePdf ? documents : null;
  }

  async function reportDeliveryFailure(d, reason, { transient = false } = {}) {
    console.error(`sale ${d.sale_id} not delivered: ${reason}`);
    const res = await api("/api/bot/deliveries/failed", {
      method: "POST",
      body: { sale_id: d.sale_id, reason, transient },
    });
    if (res.error) console.error(`could not report failure for sale ${d.sale_id}:`, res.message);
  }

  async function deliverOne(d) {
    let guild = null;
    const waiting = awaitingCompletion.get(d.sale_id);
    let alreadyHad = waiting?.alreadyHad ?? false;
    let added = waiting?.added === true;

    if (d.grant_role_id) {
      const result = await grantRole(d);
      if (result.refused) {
        deferRetry(deliveryRetry, d.sale_id, d.guild_id, result.refused === BUYER_MISSING ? "member" : "role");
        await reportDeliveryFailure(d, result.refused);
        return;
      }
      guild = result.guild;
      alreadyHad = result.alreadyHad;
      added = added || result.added;
    }
    awaitingCompletion.set(d.sale_id, { d, alreadyHad, added, since: waiting?.since ?? Date.now() });

    await completeDelivery(d.sale_id, guild);
  }

  // The buyer's DM for a delivered sale. A message Discord could not take now stays in the outbox for a later poll.
  async function sendDeliveryMessage(saleId, { guildId, userId, product, serverName, grantsRole, roleExpiresAt, code, note, subscription }) {
    const theme = await themeFor(guildId);
    const documents = withManage(await purchaseDocuments(saleId).catch(() => null), subscription);
    const blocks = deliveryBlocks({ locale: theme.locale, product, serverName, grantsRole, roleExpiresAt, code, message: note, subscription });
    let dmSent = false;
    try {
      dmSent = await sendDm(userId, message(fromRender(themedDelivery(theme, product, blocks, documents))));
    } catch (error) {
      const again = outbox.defer(saleId);
      console.error(`DM failed for sale ${saleId}, ${again ? "will retry" : "gave up, the buyer can use /purchases"}:`, error?.message || error);
      return { dmSent, documents };
    }
    outbox.remove(saleId);
    if (!dmSent) console.warn(`sale ${saleId} delivered, but the buyer's DMs are closed. They can use /purchases.`);
    return { dmSent, documents };
  }

  // Messages left over from a failed DM or a restart. What the buyer bought is read again, so a sale that was refunded,
  // disputed or never finished in the meantime sends nothing.
  async function sendWaitingMessages() {
    for (const [saleId, job] of outbox.due().slice(0, MESSAGES_PER_POLL)) {
      if (stopping) return;
      if (awaitingCompletion.has(saleId)) continue;
      try {
        const query = `guild_id=${encodeURIComponent(job.guildId)}&user_id=${encodeURIComponent(job.userId)}`;
        const data = await api(`/api/bot/purchases?${query}`);
        if (data.error || !Array.isArray(data.purchases)) {
          outbox.defer(saleId);
          continue;
        }
        const purchase = data.purchases.find((item) => item?.id === saleId);
        if (!purchase || purchase.delivered !== true || purchase.refunded || purchase.disputed || purchase.dispute_lost || purchase.role_removed) {
          outbox.remove(saleId);
          continue;
        }
        const guild = purchase.grants_role ? await fetchGuild(job.guildId).catch(() => null) : null;
        await sendDeliveryMessage(saleId, {
          guildId: job.guildId,
          userId: job.userId,
          product: purchase.product,
          serverName: guild?.name ?? null,
          grantsRole: purchase.grants_role === true,
          roleExpiresAt: purchase.role_expires_at,
          code: purchase.code,
          note: purchase.message,
          subscription: job.subscription,
        });
      } catch (error) {
        outbox.defer(saleId);
        console.error(`delivery message for sale ${saleId} failed, will retry:`, describeError(error));
      }
    }
  }

  async function completeDelivery(saleId, knownGuild = null) {
    const entry = awaitingCompletion.get(saleId);
    if (!entry) return { error: false };
    const { d } = entry;

    // Written before the sale is marked delivered: after that quickpay no longer lists it, so a crash or a Discord
    // outage would leave the buyer without a message.
    if (d.silent !== true) outbox.add(d.sale_id, { guildId: d.guild_id, userId: d.discord_user_id, subscription: subscriptionOf(d) });

    const done = await api("/api/bot/deliveries/complete", {
      method: "POST",
      body: { sale_id: d.sale_id, role_already_held: entry.alreadyHad },
    });
    if (done.error) {
      if (done.held === true) await holdDelivery(entry, done);
      else console.error(`could not mark sale ${d.sale_id} delivered:`, done.message);
      return done;
    }
    awaitingCompletion.delete(d.sale_id);
    deliveryRetry.delete(d.sale_id);

    if (done.refunded) {
      outbox.remove(d.sale_id);
      if (d.grant_role_id && entry.alreadyHad === false) {
        console.warn(`sale ${d.sale_id} was refunded before delivery finished. Nothing was sent and its role is queued for removal.`);
      } else {
        grantMemory.forget(d.sale_id);
        console.warn(`sale ${d.sale_id} was refunded before delivery finished, so nothing was sent.`);
      }
      return done;
    }
    grantMemory.forget(d.sale_id);
    if (done.held === true) {
      outbox.remove(d.sale_id);
      console.warn(`sale ${d.sale_id} was delivered before but is now held: ${done.message}. Nothing was sent.`);
      return done;
    }
    if (d.silent === true) {
      console.log(`sale ${d.sale_id} renewed a subscription whose role is still held; no DM sent`);
      return done;
    }

    let guild = knownGuild;
    if (d.grant_role_id && !guild) guild = await fetchGuild(d.guild_id).catch(() => null);

    const { dmSent, documents } = await sendDeliveryMessage(d.sale_id, {
      guildId: d.guild_id,
      userId: d.discord_user_id,
      product: d.product,
      serverName: guild?.name ?? null,
      grantsRole: Boolean(d.grant_role_id),
      roleExpiresAt: done.role_expires_at,
      code: d.delivery_code,
      note: d.delivery_message,
      subscription: subscriptionOf(d),
    });

    const key = pendingKey(d.pay_link_id, d.discord_user_id, d.guild_id);
    const pending = key ? pendingInteractions.get(key) : null;
    if (pending) {
      pendingInteractions.delete(key);
      const completeTheme = await themeFor(d.guild_id);
      pending.interaction
        .editReply(message(fromRender(renderBotMessage("complete", completeTheme, { product: d.product, dmSent, documents }))))
        .catch(() => {});
    }
    return done;
  }

  async function holdDelivery({ d, added }, done) {
    outbox.remove(d.sale_id);
    awaitingCompletion.delete(d.sale_id);
    deliveryRetry.delete(d.sale_id);
    console.warn(`sale ${d.sale_id} is held and was not delivered: ${done.message}`);
    const botGrant =
      added ||
      (d.role_granted !== true &&
        grantMemory.added(d.sale_id) &&
        !grantMemory.grantedFor(d.guild_id, d.discord_user_id, d.grant_role_id, d.sale_id));
    if (!botGrant || !d.grant_role_id || done.keep_role === true || !DISPUTE_HOLDS.includes(done.reason)) return;

    await takeBackRole(d.sale_id, {
      guildId: d.guild_id,
      userId: d.discord_user_id,
      roleId: d.grant_role_id,
      reason: done.reason,
    });
  }

  async function takeBackRole(saleId, job) {
    let gone = null;
    let failure = null;
    try {
      const guild = await fetchGuild(job.guildId);
      const role = guild ? await fetchRole(guild, job.roleId) : null;
      const member = role ? await fetchMember(guild, job.userId) : null;
      if (!guild) gone = "the bot is not in the server anymore";
      else if (!role) gone = "the role no longer exists";
      else if (!member) gone = "the buyer is not in the server anymore";
      else if (member.roles.cache.has(role.id)) {
        await member.roles.remove(role, `quickpay sale ${saleId} held for a dispute`);
      }
    } catch (error) {
      if (isCode(error, DISCORD.UNKNOWN_GUILD)) gone = "the bot is not in the server anymore";
      else if (isCode(error, DISCORD.UNKNOWN_ROLE)) gone = "the role no longer exists";
      else if (isCode(error, DISCORD.UNKNOWN_MEMBER, DISCORD.UNKNOWN_USER)) gone = "the buyer is not in the server anymore";
      else failure = error;
    }

    if (!failure) {
      if (gone) console.warn(`gave up taking back the role for held sale ${saleId}: ${gone}`);
      removalQueue.done(saleId);
      return true;
    }

    if (!removalQueue.has(saleId)) removalQueue.add(saleId, job);
    const next = removalQueue.failed(saleId);
    if (next?.expired) {
      console.error(`gave up taking back the role for held sale ${saleId} after 30 days of failures:`, describeError(failure));
      removalQueue.done(saleId);
      return false;
    }
    const minutes = Math.max(1, Math.round((next?.delay ?? RETRY_MIN_MS) / 60_000));
    console.error(`could not take back the role for held sale ${saleId}, will retry in ${minutes} min:`, describeError(failure));
    return false;
  }

  function dropStaleRemovals(listedSales, granting) {
    for (const [saleId, job] of removalQueue.list()) {
      const roleKey = `${job.guildId}:${job.userId}:${job.roleId}`;
      if (listedSales.has(saleId) || granting.has(roleKey) || grantMemory.grantedFor(job.guildId, job.userId, job.roleId, saleId)) {
        console.warn(`dropped the queued role removal for held sale ${saleId}: the sale or another sale for the same role is being handled again`);
        removalQueue.done(saleId);
      }
    }
  }

  async function retryRemovals() {
    for (const [saleId, job] of removalQueue.due()) {
      if (stopping) return;
      await takeBackRole(saleId, job);
    }
  }

  async function finishRevocation(saleId, failed) {
    const res = await api("/api/bot/revocations/complete", {
      method: "POST",
      body: failed ? { sale_id: saleId, failed } : { sale_id: saleId },
    });
    if (res.error) console.error(`could not finish revocation for sale ${saleId}:`, res.message);
    else if (failed) console.error(`role removal failed for sale ${saleId}: ${failed}`);
    else grantMemory.forget(saleId);
    return !res.error;
  }

  async function revokeOne(r) {
    const guild = await fetchGuild(r.guild_id);
    if (!guild) {
      const since = removalQueue.orphanedSince(r.sale_id);
      if (Date.now() - since < ORPHAN_GIVE_UP_MS) {
        return finishRevocation(r.sale_id, "The bot is not in the server anymore.");
      }
      console.warn(
        `gave up removing the role for sale ${r.sale_id}: the bot has not been in server ${r.guild_id} for 7 days. If the bot is added back, remove that role by hand.`
      );
      const finished = await finishRevocation(r.sale_id);
      if (finished) removalQueue.adopted(r.sale_id);
      return finished;
    }
    removalQueue.adopted(r.sale_id);

    const role = await fetchRole(guild, r.role_id);
    if (!role) return finishRevocation(r.sale_id);

    if (r.delivered === false && r.role_granted !== true && grantMemory.get(r.sale_id) !== false) {
      return finishRevocation(r.sale_id);
    }

    const member = await fetchMember(guild, r.discord_user_id);
    if (!member) return finishRevocation(r.sale_id);

    try {
      await member.roles.remove(role, `quickpay sale ${r.sale_id} ${revocationReason(r)}`);
    } catch (error) {
      if (isCode(error, DISCORD.UNKNOWN_MEMBER, DISCORD.UNKNOWN_ROLE)) return finishRevocation(r.sale_id);
      if (isCode(error, DISCORD.MISSING_PERMISSIONS, DISCORD.MISSING_ACCESS)) {
        return finishRevocation(
          r.sale_id,
          "Discord refused. Check that the quickpay role sits above it and has Manage Roles."
        );
      }
      throw error;
    }

    if (!(await finishRevocation(r.sale_id))) {
      deferRetry(revocationRetry, r.sale_id, r.guild_id);
      return;
    }
    revocationRetry.delete(r.sale_id);

    const revocationTheme = await themeFor(r.guild_id);
    const blocks = revocationBlocks({
      locale: revocationTheme.locale,
      product: r.product,
      serverName: guild.name,
      refunded: r.refunded,
      disputeLost: r.dispute_lost === true,
      subscription: typeof r.subscription === "string" ? r.subscription : null,
    });
    await sendDm(r.discord_user_id, message(toPanel(blocks))).catch(() => false);
  }

  async function reportNotice(id, failed) {
    const res = await api("/api/bot/notices/complete", {
      method: "POST",
      body: failed ? { notice_id: id, failed } : { notice_id: id },
    });
    if (res.error) console.error(`could not report notice ${id}:`, res.message);
    return !res.error;
  }

  async function deliverNotice(notice) {
    if (!noticeLog.wasSent(notice.id)) {
      let failed = null;
      try {
        const payload = { ...message(toPanel(noticeBlocks(notice))), allowedMentions: { parse: [] } };
        if (!(await sendDm(notice.discord_user_id, payload))) failed = DMS_CLOSED;
      } catch (error) {
        failed = String(error?.message || error).slice(0, 200) || "DM failed";
      }
      if (failed) {
        console.warn(`notice ${notice.id} not sent: ${failed}`);
        deferRetry(noticeRetry, notice.id, null);
        await reportNotice(notice.id, failed);
        return;
      }
      if (!noticeLog.markSent(notice.id)) {
        console.error(`notice ${notice.id} was sent but could not be recorded; it may be sent again after a restart`);
      }
    }

    if (await reportNotice(notice.id)) {
      noticeLog.forget(notice.id);
      noticeRetry.delete(notice.id);
    } else {
      deferRetry(noticeRetry, notice.id, null);
    }
  }

  async function deliverNotices(notices) {
    if (!Array.isArray(notices)) return;
    for (const notice of notices.slice(0, NOTICES_PER_POLL)) {
      if (stopping) return;
      if (!notice || typeof notice.id !== "string" || typeof notice.discord_user_id !== "string") continue;
      if (isDeferred(noticeRetry, notice.id)) continue;
      try {
        await deliverNotice(notice);
      } catch (error) {
        deferRetry(noticeRetry, notice.id, null);
        console.error(`notice ${notice.id} failed, will retry:`, describeError(error));
      }
    }
  }

  async function announceCheckouts(checkouts) {
    if (!Array.isArray(checkouts)) return;

    for (const c of checkouts) {
      const key = pendingKey(c.id, c.discord_user_id);
      const pending = key ? pendingInteractions.get(key) : null;
      if (pending) {
        if (c.status === "EXPIRED") pendingInteractions.delete(key);
        const theme = await themeFor(pending.guildId);
        await pending.interaction.editReply(message(fromRender(checkoutPanel(c, theme)))).catch(() => {});
      }

      const res = await api("/api/bot/checkouts/announced", {
        method: "POST",
        body: { pay_link_id: c.id },
      });
      if (res.error) console.error(`could not ack checkout ${c.id}:`, res.message);
    }
  }

  async function tick() {
    const data = await api("/api/bot/deliveries");
    if (data.error || !Array.isArray(data.deliveries)) {
      backoffUntil = Date.now() + 60_000;
      if (data.error) console.error("could not fetch deliveries:", data.message);
      return;
    }
    backoffUntil = 0;
    lastPollAt = Date.now();

    await announceCheckouts(data.checkouts);

    if (grantMemory.problem) {
      if (Date.now() - stateWarnedAt > STATE_WARN_MS) {
        stateWarnedAt = Date.now();
        console.error(`role deliveries and removals are paused: ${grantMemory.problem}`);
      }
      await finishTick(data);
      return;
    }

    const granting = new Set(
      data.deliveries
        .filter((d) => d.grant_role_id)
        .map((d) => `${d.guild_id}:${d.discord_user_id}:${d.grant_role_id}`)
    );
    const seen = new Set([
      ...data.deliveries.map((d) => d.sale_id),
      ...(Array.isArray(data.revocations) ? data.revocations.map((r) => r.sale_id) : []),
    ]);

    dropStaleRemovals(seen, granting);

    for (const d of data.deliveries) {
      if (stopping) return;
      if (isDeferred(deliveryRetry, d.sale_id)) continue;
      try {
        await deliverOne(d);
      } catch (error) {
        deferRetry(deliveryRetry, d.sale_id, d.guild_id);
        console.error(`delivery failed for sale ${d.sale_id}, will retry:`, error?.message || error);
        await reportDeliveryFailure(d, String(error?.message || error).slice(0, 200), { transient: true }).catch(() => {});
      }
    }

    for (const r of Array.isArray(data.revocations) ? data.revocations : []) {
      if (stopping) return;
      if (granting.has(`${r.guild_id}:${r.discord_user_id}:${r.role_id}`)) continue;
      if (isDeferred(revocationRetry, r.sale_id)) continue;
      try {
        await revokeOne(r);
      } catch (error) {
        deferRetry(revocationRetry, r.sale_id, r.guild_id);
        console.error(`role removal failed for sale ${r.sale_id}, will retry:`, error?.message || error);
      }
    }

    await retryRemovals();
    if (stopping) return;

    for (const map of [deliveryRetry, revocationRetry]) {
      for (const saleId of map.keys()) if (!seen.has(saleId)) map.delete(saleId);
    }

    for (const [saleId, entry] of awaitingCompletion) {
      if (seen.has(saleId)) continue;
      try {
        const done = await completeDelivery(saleId);
        if (done.error && (!transientStatus(done.status) || Date.now() - entry.since > AWAIT_MAX_MS)) {
          awaitingCompletion.delete(saleId);
        }
      } catch (error) {
        console.error(`could not finish delivery for sale ${saleId}:`, describeError(error));
        if (Date.now() - entry.since > AWAIT_MAX_MS) awaitingCompletion.delete(saleId);
      }
    }

    await finishTick(data);
  }

  async function finishTick(data) {
    await sendWaitingMessages();

    const listedNotices = new Set(
      (Array.isArray(data.notices) ? data.notices : []).map((notice) => notice?.id).filter(Boolean)
    );
    for (const id of noticeRetry.keys()) if (!listedNotices.has(id)) noticeRetry.delete(id);
    await deliverNotices(data.notices);

    const cutoff = Date.now() - 16 * 60 * 1000;
    for (const [key, value] of pendingInteractions) {
      if (value.at < cutoff) pendingInteractions.delete(key);
    }
  }

  function deliverPending() {
    if (stopping || ticking || Date.now() < backoffUntil) return ticking ?? Promise.resolve();
    ticking = (async () => {
      try {
        await tick();
      } catch (error) {
        console.error("delivery loop error:", describeError(error));
      } finally {
        ticking = null;
      }
    })();
    return ticking;
  }

  return {
    deliverPending,
    tick,
    releaseRetries,
    pendingInteractions,
    rememberCheckout,
    removalQueue,
    stop() {
      stopping = true;
      return ticking ?? Promise.resolve();
    },
    status() {
      return { lastPollAt };
    },
  };
}

function checkoutPanel({ status, product }, theme = DEFAULT_BOT_THEME) {
  return renderBotMessage(status === "EXPIRED" ? "expired" : "canceled", theme, { product });
}

module.exports = { DISCORD, RETRY_MIN_MS, botMember, createDeliveryLoop, isCode };
