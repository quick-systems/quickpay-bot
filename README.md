<p align="center">
  <img alt="quickpay bot banner" src="img/banner.png">
</p>

<h1 align="center">quickpay-bot</h1>

<p align="center">
  <strong>The Discord half of <a href="https://github.com/quick-systems/quickpay">quickpay</a>.</strong>
</p>

<p align="center">
  Lists a server's products, hands buyers a Stripe payment link, then grants the
  role, hands out a code and DMs the delivery message once the payment clears.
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
| `/buy [code]` | Lists the server's products with descriptions, stock and access length, then returns a Stripe checkout link. Sold out products are shown but cannot be picked. An optional discount code is applied at checkout. |
| `/purchases` | Ephemeral list of your latest 15 purchases in this server: status, role end date and any codes you received (behind a spoiler). |
| `/help` | Explains what quickpay is and how selling works. |
| `/dashboard` | Ephemeral link to the seller dashboard. |

`/buy` and `/purchases` only work inside a server. If the server's shop is not
ready (no seller linked, Stripe not connected or not finished), `/buy` says
which one it is.

The bot also syncs join and leave events to the backend, so the dashboard always
knows which servers it is in.

## Role sync

The dashboard's role picker is fed by the bot. It posts every role in a server
(id, name, color, position, managed flag, permission bitfield) plus the position
of its own highest role:

- once per server on startup, one server per second,
- when it joins a server,
- a few seconds after any role is created, edited, moved or deleted (debounced
  per server, so dragging roles around sends one update).

The backend uses this to flag roles the bot cannot sell before a seller picks
them.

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

## Role safety

Before granting anything the bot re-checks the role on Discord itself. It
refuses, and reports the reason to the dashboard, when:

- the role no longer exists,
- it is `@everyone`,
- it is managed by an integration or another bot,
- it carries any staff permission (Administrator, Manage Server, Manage Roles,
  Ban Members, Timeout Members and the rest of the list in
  [`src/safety.js`](src/safety.js), the same list the website uses),
- the bot lacks **Manage Roles**,
- the role sits at or above the bot's highest role.

A permission bitfield it cannot read is treated as dangerous.

**The quickpay bot role must sit above every role it sells** in Server
Settings, Roles. Discord refuses the grant otherwise, and the sale shows the
reason in the dashboard until the role is moved.

## Delivery loop

Payments are recorded by quickpay's Stripe webhook, not by the bot. Every 15
seconds the bot asks for paid but undelivered sales and hands them out:

1. Run the role safety checks and grant the role, if the product has one. A
   refusal is reported to the backend with a reason the seller can act on, and
   the sale is retried with a growing delay (1 minute, doubling up to 15). The
   backend stops after 40 attempts; the seller can redeliver from the
   dashboard. A buyer who left the server is reported the same way.
2. Tell the backend the sale is delivered. For a timed role the reply carries
   the date the role ends.
3. DM the buyer: what they bought, the role and its end date, their code and
   the seller's message. Closed DMs do not block delivery; the buyer can run
   `/purchases` to see it all.
4. Flip their original ephemeral checkout message to *"Payment complete"* if
   the interaction token is still alive (roughly 15 minutes). This also works
   after the message was changed to *"Payment canceled"*, because a canceled
   link can still be paid; only an expired link lets go of the message.

A role grant is idempotent but a DM is not. The DM is only sent after the
backend confirms step 2, and a sale whose role was granted but not yet
confirmed is never granted again, so a backend outage retries the confirmation
only.

Codes are picked and reserved by the backend at checkout. The bot only passes
them on.

`role_already_held` tells the backend whether the buyer had the role before
any quickpay grant. A role the bot added for another sale that is still being
confirmed does not count, and a redelivered sale reuses the grant the backend
stored for it (`role_granted` in the poll) instead of reading the role the bot
already gave. The backend also treats a role from another delivered quickpay
sale that has not been removed yet as a quickpay grant, so overlapping sales
never strip a role someone still pays for.

If the backend answers that the sale was refunded while the bot was granting
the role, nothing is sent, the bot keeps its record that it added the role
(in `data/grants.json`) and the backend queues the removal.

Whenever the bot adds the role for a sale itself, it records that before
calling Discord, so a retry or a restart never reports that role as held
before. A record of a role the bot added is kept until the backend confirms the
sale or the removal, however long that takes; only records of roles the buyer
already had expire after 30 days. A record older than 30 days still answers for
its own sale, but no longer makes a later sale for the same buyer and role
count as a quickpay grant. Keep `data/` (or `BOT_STATE_FILE`) on persistent
storage: if it is lost between a grant and its confirmation, the bot can no
longer tell its own grant from a role the buyer already had, and a refund of
that unconfirmed sale leaves the role in place. A missing file is logged at
startup and the bot starts empty, so restore the file before starting the bot
if it ever handed out roles. A file that exists but cannot be read or parsed is
left untouched and pauses every role delivery and removal (checkout updates and
notices keep going) until it is restored, or deliberately removed, and the bot
is restarted.

If the backend holds the sale instead (`held` in a 409 reply, for example
because the payment was disputed after the poll), nothing is sent and nothing
is announced. For a dispute hold the bot takes back a role it added for that
sale, including one it added before a restart (read from `data/grants.json`),
unless the backend says another quickpay sale still covers it or another
unconfirmed grant of the bot does. A sale that is held while the bot is down is
no longer listed, so its role stays until the dispute closes. A won
dispute lists the sale again and it is delivered then; a lost one comes back as
a revocation.

## Role removal

Timed roles and refunded purchases come back from the same poll as
revocations. For each one the bot removes the role if the buyer is still in the
server and still has it, then tells the backend. A buyer who left or a role
that was deleted counts as done. If Discord refuses (role order or missing
Manage Roles), the reason is reported and the backend tries again an hour
later. The buyer gets a short DM saying their access ended, that the purchase
was refunded, or that the payment was reversed after a dispute.

For a revocation the backend marks as delivered the bot always removes the
role: the backend already skipped buyers who held it before quickpay and roles
another active sale still covers. The same goes for an undelivered revocation
with `role_granted: true`, which the backend sends for a sale it once delivered
with a quickpay role (a redelivery or a late code). Its local record only
decides for sales that were never confirmed, such as a sale whose dispute was
lost before delivery finished.

## Account notices

The same poll carries up to 20 `notices`, such as payouts moving to another
account or a payout handover waiting to be accepted. The bot DMs each one as
plain text (markdown escaped, no mentions) and then acknowledges it at
`/api/bot/notices/complete`. If the DM fails the backend is told and retries
later with a growing delay. A notice that was sent but not acknowledged is
written to `data/notices.json`, so after a restart it is only acknowledged,
never sent twice.

`/purchases` shows a disputed order as disputed and hides its code until the
dispute closes, and an order reversed after a lost dispute without code or
role details.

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

```bash
npm test   # role safety, formatting and the delivery loop, no Discord connection needed
```

## Deploying an update

The full, ordered procedure is `quickpay/DEPLOYMENT_CHECKLIST.md` (steps K3 to
K6). In short:

1. Apply the quickpay migrations **before** any new code goes live. From the
   quickpay repo run `node scripts/migrate.mjs --status` (no migration may show
   as `changed`), then `node scripts/migrate.mjs`. This release adds ten:
   `20261124000000_guild_commerce`, `20261125000000_guild_payout_transfer`,
   `20261125100000_rate_limits`, `20261126000000_disputes`,
   `20261126010000_quickshop_hardening`,
   `20261126020000_payout_events_and_notices`,
   `20261126030000_account_deletion`,
   `20261126050000_quickshop_order_disputes`,
   `20261126060000_quickshop_invite_discord_id` and
   `20261126070000_plugin_claim_token`.
2. Run `node scripts/refresh-subscription-status.mjs` in the quickpay repo, dry
   run first, then with `--commit`.
3. Deploy the quickpay website.
4. Restart the bot within 15 minutes of that deploy, with exactly one instance
   running: stop the old process before starting the new one. The new website
   holds every role delivery until the new bot has synced the server's roles,
   and only the new bot works through the revocation and notice queues.

`DISCORD_TOKEN`, `BOT_SECRET` and `QUICKPAY_API_URL` stay the same. The new
`BOT_STATE_FILE` (default `data/grants.json`) and `BOT_NOTICE_FILE` (default
`data/notices.json`) are optional; keep them on persistent storage. Running the
new bot against an old website breaks `/purchases`, role sync and failure
reports, since those endpoints do not exist there yet.

## Hosting

A long running process: a VPS, Railway, Fly.io or a systemd unit. **Not
serverless.** The delivery loop needs the process to stay up, so it cannot run
on Vercel. Node 18 or newer.

The bot only uses the `Guilds` intent and only needs the **Manage Roles**
permission. No privileged intents.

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
