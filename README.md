<p align="center">
  <img alt="quickpay bot banner" src="img/banner.png">
</p>

<h1 align="center">quickpay-bot</h1>

<p align="center">
  <strong>The Discord half of <a href="https://github.com/quick-systems/quickpay">quickpay</a>.</strong>
</p>

<p align="center">
  Lists a server's products, hands buyers a Stripe payment link, then grants the
  role and DMs the delivery message once the payment clears.
</p>

<p align="center">
  <a href="https://discord.js.org"><img alt="discord.js 14.27" src="https://img.shields.io/badge/discord.js-14.27-5865f2?logo=discord&logoColor=white"></a>
  <a href="https://nodejs.org"><img alt="Node 18+" src="https://img.shields.io/badge/Node-18%2B-339933?logo=node.js&logoColor=white"></a>
  <a href="https://discord.com/developers/docs/components/reference"><img alt="Components V2" src="https://img.shields.io/badge/Components-V2-b66dff"></a>
</p>

<p align="center">
  <a href="https://quickpay.kotelek.dev">Live site</a> &nbsp;&bull;&nbsp;
  <a href="https://discord.gg/HJJtYx3jJT">Discord</a>
</p>

---

## What it is

A deliberately thin client. The bot holds **no Stripe keys, no database
credentials and no seller data**. Every decision is made by the quickpay backend
and reached over HTTPS with a shared `BOT_SECRET`.

That means a compromised bot host leaks nothing that can move money.

## Commands

| Command | Does |
|---|---|
| `/buy [code]` | Lists the server's products in a select menu, then returns a Stripe checkout link. An optional discount code is applied at checkout. |
| `/help` | Explains what quickpay is and how selling works. |
| `/dashboard` | Ephemeral link to the seller dashboard. |

The bot also syncs join and leave events to the backend, so the dashboard always
knows which servers it is in.

## Components V2

Every message is built with Discord's newer component set, meaning containers
with an accent bar, real separators, and sections with a button pinned to the
right, rather than legacy embeds. The builders live in [`src/ui.js`](src/ui.js):

```js
message(
  panel([
    "## Almost there",
    divider(),
    linkSection("Your payment link is ready.", { label: "Pay now", url }),
    divider(),
    "-# Delivered automatically once payment succeeds.",
  ])
)
```

`message()` and `ephemeral()` attach `MessageFlags.IsComponentsV2`, which a V2
message must always carry and which can never be added to a message that was
created without it.

## Delivery loop

Payments are recorded by quickpay's Stripe webhook, not by the bot. Every 15
seconds the bot asks for paid but undelivered sales and hands them out:

1. Grant the role, if the product has one. A failure here leaves the sale
   pending, so it retries once the seller fixes the bot's role position.
2. DM the buyer a completion message, and flip their original ephemeral checkout
   message to *"Payment complete"* if the interaction token is still alive
   (roughly 15 minutes).
3. Tell the backend the sale is delivered.

Step 3 is tracked separately from steps 1 and 2. A role grant is idempotent but
a DM is not, so if the backend is unreachable only the *confirmation* retries,
never the delivery.

## Running locally

```bash
npm install
cp .env.example .env   # then fill it in
npm start
```

| Variable | |
|---|---|
| `DISCORD_TOKEN` | Bot token from the Discord Developer Portal. |
| `BOT_SECRET` | Must match `BOT_SECRET` in the quickpay app, or every call is a 401. |
| `QUICKPAY_API_URL` | Base URL of the quickpay app. Defaults to production. |

Slash commands register globally on startup. The first registration takes a few
minutes to propagate.

## Hosting

A long running process: a VPS, Railway, Fly.io or a systemd unit. **Not
serverless.** The delivery loop needs the process to stay up, so it cannot run
on Vercel. Node 18 or newer.

## The quick systems family

| Repo | What |
|---|---|
| [**quickpay**](https://github.com/quick-systems/quickpay) | Payments for Discord servers and websites. This bot's backend. |
| [**quickpay-bot**](https://github.com/quick-systems/quickpay-bot) | This repo. |
| [**quickshop**](https://github.com/quick-systems/quickshop) | A ready made storefront for Minecraft servers, on the same Stripe Connect plumbing. |
| [**minecraft-plugin**](https://github.com/quick-systems/minecraft-plugin) | The Spigot plugin that delivers paid quickshop orders in game. |
| [**quickshop-themes**](https://github.com/quick-systems/quickshop-themes) | Community CSS themes for quickshop storefronts. |

## License

Proprietary. Copyright 2024 to 2026 [xKotelek](https://kotelek.dev). All rights
reserved.
