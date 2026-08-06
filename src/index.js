"use strict";

require("dotenv/config");

const {
  Client,
  GatewayIntentBits,
  Events,
  REST,
  Routes,
  SlashCommandBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  MessageFlags,
} = require("discord.js");

const { api, BASE } = require("./api");
const {
  GREEN,
  RED,
  divider,
  ephemeral,
  errorPanel,
  linkSection,
  message,
  panel,
  row,
} = require("./ui");

const TOKEN = process.env.DISCORD_TOKEN;
const DASH_URL = BASE + "/dash";

// Ephemeral checkout messages, keyed by buyer id, so delivery can edit them to
// "payment complete". Discord interaction tokens are valid ~15 minutes; past
// that the edit just fails and the DM is the confirmation instead.
const pendingInteractions = new Map();

if (!TOKEN) {
  console.error("Set DISCORD_TOKEN in .env");
  process.exit(1);
}

// A stray rejection anywhere would otherwise exit the process and drop every
// pending checkout with it. Log it and keep the bot online.
process.on("unhandledRejection", (reason) => {
  console.error("unhandled rejection:", reason);
});

const commands = [
  new SlashCommandBuilder()
    .setName("buy")
    .setDescription("Buy a product from this server")
    .addStringOption((o) =>
      o.setName("code").setDescription("Discount code (optional)").setRequired(false)
    ),
  new SlashCommandBuilder().setName("help").setDescription("Learn how quickpay works"),
  new SlashCommandBuilder().setName("dashboard").setDescription("Get your quickpay dashboard link"),
].map((c) => c.toJSON());

// Only the Guilds intent is needed: slash commands and join/leave events do not
// require privileged message intents.
const client = new Client({ intents: [GatewayIntentBits.Guilds] });

async function registerCommands(appId) {
  const rest = new REST({ version: "10" }).setToken(TOKEN);
  await rest.put(Routes.applicationCommands(appId), { body: commands });
}

client.once(Events.ClientReady, async (c) => {
  console.log(`Logged in as ${c.user.tag} (application ${c.application.id})`);
  console.log(`Set DISCORD_BOT_CLIENT_ID=${c.application.id} in quickpay so invites add THIS bot.`);
  try {
    await registerCommands(c.application.id);
    console.log(`Registered ${commands.length} slash command(s).`);
  } catch (error) {
    console.error("Command registration failed:", error);
  }
  c.user.setActivity("your server shop");

  // Hand out paid products: grant roles and DM delivery messages.
  deliverPending();
  setInterval(deliverPending, 15000);
});

/**
 * Sales already handed out by this process but not yet confirmed to the
 * backend. A failed confirmation must retry only the confirmation, never the
 * delivery: granting a role twice is harmless, but the DM is not idempotent,
 * and on a 15 second poll an unreachable backend would otherwise message the
 * buyer again every tick for as long as the outage lasted.
 */
const awaitingCompletion = new Set();

/** Set while the backend is unreachable, so an outage is not hammered. */
let backoffUntil = 0;

/** Tells the backend a sale is handed out. Returns whether it stuck. */
async function markDelivered(saleId) {
  const res = await api("/api/bot/deliveries/complete", {
    method: "POST",
    body: { sale_id: saleId },
  });
  if (res.error) {
    console.error(`could not mark sale ${saleId} delivered:`, res.message);
    return false;
  }
  awaitingCompletion.delete(saleId);
  return true;
}

/**
 * Polls quickpay for paid-but-undelivered purchases and hands them out: grants
 * the role (if any) and DMs the delivery message (if any), then marks the sale
 * delivered. Role failures are left undelivered so they retry once the seller
 * fixes the bot's permissions or role order; DM failures do not block.
 *
 * The same poll carries checkouts that ended without a sale, which is how a
 * canceled or expired payment reaches the buyer's message.
 */
async function deliverPending() {
  if (Date.now() < backoffUntil) return;

  const data = await api("/api/bot/deliveries");
  if (data.error || !Array.isArray(data.deliveries)) {
    backoffUntil = Date.now() + 60_000;
    if (data.error) console.error("could not fetch deliveries:", data.message);
    return;
  }
  backoffUntil = 0;

  await announceCheckouts(data.checkouts);

  for (const d of data.deliveries) {
    // Handed out already on an earlier tick; the backend just never heard.
    if (awaitingCompletion.has(d.sale_id)) {
      await markDelivered(d.sale_id);
      continue;
    }

    let roleOk = true;
    try {
      if (d.grant_role_id) {
        const guild = await client.guilds.fetch(d.guild_id).catch(() => null);
        const member = guild ? await guild.members.fetch(d.discord_user_id).catch(() => null) : null;
        if (member) {
          await member.roles.add(d.grant_role_id);
        } else {
          roleOk = false;
        }
      }
    } catch (error) {
      roleOk = false;
      console.error(`role grant failed for sale ${d.sale_id}:`, error?.message || error);
    }

    // Finalize only once the role part is done (a failed role grant stays
    // pending and retries next poll). DM a single completion confirmation.
    if (!d.grant_role_id || roleOk) {
      const user = await client.users.fetch(d.discord_user_id).catch(() => null);
      if (user) {
        await user
          .send(message(deliveryPanel(d)))
          .catch(() => {}); // DMs closed - best effort, does not block completion
      }
      // Flip the buyer's original "Almost there" message to "payment complete".
      const pending = pendingInteractions.get(d.discord_user_id);
      if (pending) {
        pendingInteractions.delete(d.discord_user_id);
        pending.interaction
          .editReply(
            message(
              panel(
                [
                  "## Payment complete",
                  divider(),
                  `**${d.product}** is yours. Check your DMs for the details.`,
                ],
                { color: GREEN }
              )
            )
          )
          .catch(() => {}); // token expired (>15 min) - the DM already confirmed it
      }

      // Record locally that the buyer has it before telling the backend, so a
      // failed confirmation cannot cause a second delivery.
      awaitingCompletion.add(d.sale_id);
      await markDelivered(d.sale_id);
    }
  }

  // Drop checkout messages we can no longer edit, so the map does not grow.
  const cutoff = Date.now() - 16 * 60 * 1000;
  for (const [key, value] of pendingInteractions) {
    if (value.at < cutoff) pendingInteractions.delete(key);
  }
}

/**
 * Corrects the buyer's checkout message once a payment is canceled or its link
 * expires. Neither outcome produces a sale, so without this the "Almost there"
 * card would sit there offering a button that goes nowhere.
 *
 * Each one is acknowledged whether or not the message could be edited: a buyer
 * whose message is gone (or whose interaction token has lapsed) has nothing
 * left to correct, and leaving it unacknowledged would replay it every tick.
 */
async function announceCheckouts(checkouts) {
  if (!Array.isArray(checkouts)) return;

  for (const c of checkouts) {
    const pending = pendingInteractions.get(c.discord_user_id);
    if (pending) {
      // An expired link is dead for good. A canceled one is not: the session
      // stays live, so the entry is kept and a payment made after all can still
      // flip the same message to "payment complete".
      if (c.status === "EXPIRED") pendingInteractions.delete(c.discord_user_id);
      await pending.interaction.editReply(message(checkoutPanel(c))).catch(() => {});
    }

    const res = await api("/api/bot/checkouts/announced", {
      method: "POST",
      body: { pay_link_id: c.id },
    });
    if (res.error) console.error(`could not ack checkout ${c.id}:`, res.message);
  }
}

/** What replaces "Almost there" when a checkout ends without a payment. */
function checkoutPanel({ status, product }) {
  const name = product ? `**${product}**` : "your order";

  return panel(
    status === "EXPIRED"
      ? [
          "## Payment link expired",
          divider(),
          `The link for ${name} timed out before it was paid, and nothing was charged.`,
          divider(),
          "-# Run `/buy` again to get a fresh link.",
        ]
      : [
          "## Payment canceled",
          divider(),
          `Checkout for ${name} was closed and nothing was charged.`,
          divider(),
          "-# Run `/buy` again whenever you are ready.",
        ],
    { color: RED }
  );
}

/** The DM a buyer gets once their purchase is handed out. */
function deliveryPanel(d) {
  return panel(
    [
      "## Purchase complete",
      divider(),
      `Thanks for your support — **${d.product}** is now yours.`,
      d.grant_role_id ? "-# Your role has been added in the server." : null,
      d.delivery_message ? divider() : null,
      d.delivery_message ? `### From the seller\n${d.delivery_message}` : null,
    ],
    { color: GREEN }
  );
}

// Keep the backend's record of which servers have the bot in sync. `api`
// resolves rather than rejecting, so failures are read off the result — a
// .catch() here would never fire and every sync error would pass silently.
async function syncGuild(guildId, fields, label) {
  const res = await api("/api/bot/guild", {
    method: "POST",
    body: { guild_id: guildId, ...fields },
  });
  if (res.error) console.error(`${label} sync failed:`, res.message);
}

client.on(Events.GuildCreate, (guild) => {
  syncGuild(guild.id, { name: guild.name, added: true }, "guild add");
});

client.on(Events.GuildDelete, (guild) => {
  syncGuild(guild.id, { added: false }, "guild remove");
});

client.on(Events.InteractionCreate, async (interaction) => {
  try {
    // Every handler is awaited: returning the promise instead would let a
    // rejection escape this try/catch and take the whole process down.
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === "help") return await help(interaction);
      if (interaction.commandName === "dashboard") return await dashboard(interaction);
      if (interaction.commandName === "buy") return await buy(interaction);
    } else if (interaction.isStringSelectMenu() && interaction.customId.startsWith("qp_buy")) {
      return await handleBuySelect(interaction);
    }
  } catch (error) {
    console.error("interaction error:", error);
    if (!interaction.isRepliable()) return;
    const payload = message(errorPanel("Something went wrong. Try again in a moment."));
    const respond =
      interaction.replied || interaction.deferred
        ? interaction.editReply(payload)
        : interaction.reply({ ...payload, flags: payload.flags | MessageFlags.Ephemeral });
    respond.catch(() => {});
  }
});

async function help(interaction) {
  await interaction.reply(
    message(
      panel([
        "## How quickpay works",
        divider(),
        "quickpay turns this server into a shop. Sellers connect their own Stripe account, " +
          "so payments go straight to them — quickpay never holds the money.",
        divider(),
        "### Commands\n" +
          "**`/buy`** — browse and buy what this server sells\n" +
          "**`/dashboard`** — manage your products, codes and payouts",
        divider(),
        "-# Free to start, with a small fee per sale. Pro removes the fee entirely.",
      ])
    )
  );
}

async function dashboard(interaction) {
  await interaction.reply(
    ephemeral(
      panel([
        "## Your dashboard",
        divider(),
        linkSection("Products, discount codes, sales and payouts all live here.", {
          label: "Open dashboard",
          url: DASH_URL,
        }),
      ])
    )
  );
}

async function buy(interaction) {
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });

  const code = (interaction.options.getString("code") || "").trim().toUpperCase();

  const data = await api(`/api/bot/products?guild_id=${interaction.guildId}`);
  if (data.error) {
    return interaction.editReply(message(errorPanel("Couldn't load products. Try again in a moment.")));
  }
  if (!data.can_sell) {
    return interaction.editReply(
      message(errorPanel("This server has not connected Stripe yet, so nothing can be sold here."))
    );
  }
  if (!data.products.length) {
    return interaction.editReply(message(errorPanel("This server has no products yet.")));
  }

  const products = data.products.slice(0, 25);

  const menu = new StringSelectMenuBuilder()
    // The code is carried in the custom id so the select handler can read it.
    .setCustomId(`qp_buy:${code}`)
    .setPlaceholder("Select a product")
    .addOptions(
      products.map((p) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(p.name.slice(0, 100))
          .setDescription(`${p.price.toFixed(2)} ${p.currency}`)
          .setValue(p.id)
      )
    );

  await interaction.editReply(
    message(
      panel([
        "## Shop",
        divider(),
        products
          .map((p) => `**${p.name}** · \`${p.price.toFixed(2)} ${p.currency}\``)
          .join("\n"),
        divider(),
        code ? `Discount code **${code}** will be applied at checkout.` : null,
        row(menu),
      ])
    )
  );
}

async function handleBuySelect(interaction) {
  await interaction.deferUpdate();

  const code = interaction.customId.slice("qp_buy:".length) || "";
  const productId = interaction.values[0];
  const data = await api("/api/bot/checkout", {
    method: "POST",
    body: {
      guild_id: interaction.guildId,
      product_id: productId,
      buyer: interaction.user.tag,
      discord_user_id: interaction.user.id,
      code,
    },
  });

  if (data.error || !data.url) {
    return interaction.editReply(message(errorPanel(data.message || "Couldn't start checkout.")));
  }

  await interaction.editReply(
    message(
      panel([
        "## Almost there",
        divider(),
        linkSection("Your payment link is ready — finish it in your browser.", {
          label: "Pay now",
          url: data.url,
        }),
        divider(),
        "-# Once payment succeeds your product is delivered automatically and you get a DM.",
      ])
    )
  );

  // Remember this message so delivery can flip it to "payment complete".
  pendingInteractions.set(interaction.user.id, { interaction, at: Date.now() });
}

client.login(TOKEN);
