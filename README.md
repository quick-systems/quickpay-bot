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
  <a href="https://nodejs.org"><img alt="Node 20+" src="https://img.shields.io/badge/Node-20%2B-339933?logo=node.js&logoColor=white"></a>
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

| Command | Where | Does |
|---|---|---|
| `/buy [code]` | servers only | Private shop panel: the server's products on sale (oldest first, then role subscriptions) with description, price, stock and access length, then a Stripe payment link for the one picked. Sold out products are shown crossed out but cannot be picked. The menu holds Discord's maximum of 25 entries for products that are not sold out (a subscription with a yearly price takes two). `code` is an optional discount code, case insensitive, applied to the product picked. A pay what you want product shows "Pay what you want, from <minimum>" and opens a form for the amount (between the seller's minimum and maximum), an optional public name (at most 32 characters) and an optional public message (at most 200 characters), with no links in either, before the payment link; a discount code is ignored for it. Subscriptions take no discount codes: with a code entered, picking one is refused. |
| `/purchases` | servers only | Private list of your latest 15 purchases in this server: status, role end date, any codes you received (behind a spoiler) and the seller's message. |
| `/subscriptions` | servers only | Private list of your role subscriptions in this server (up to 6): price, status and the next payment or end date, each with a **Manage subscription** button. |
| `/help` | servers and DMs with the bot | Explains what quickpay is, lists the other commands and says it is free to start with a small fee per sale, which Pro lowers and Network removes. In a server the answer is visible to the channel. |
| `/dashboard` | servers and DMs with the bot | Private link to the seller dashboard (`QUICKPAY_API_URL/dash`). |

If the server's shop is not ready (no seller linked, Stripe not connected or not
finished), `/buy` says which one it is. quickpay limits a member to 5 checkouts
a minute per server. Reopening `/buy` for the same product and code reuses the
open payment link, except for pay what you want products and subscriptions,
which get a new link each time. A link stays valid for 24 hours (31 minutes for
products with unique codes or a buyer limit, and with a discount code that has a
usage limit). When quickpay sends links to its terms and privacy policy, the
payment link panel ends with a short note that the buyer is buying from the
server's seller and quickpay runs the checkout.

The bot also syncs join and leave events to the backend, so the dashboard always
knows which servers it is in.

## Server language and design

Every message the bot writes (panels, DMs, `/purchases`, errors, `/help`,
answers from quickpay) follows the server's language from the dashboard, one of
19 locales in [`src/i18n.js`](src/i18n.js). `/help` and `/dashboard` used in a
DM follow each member's own Discord language. Slash command descriptions are
always English. Texts a seller wrote, such as product names, delivery messages
and custom panel texts, are sent as written.

The look of the panels (colors, headings, separators, images, texts) comes from
the server's published Bot design in the dashboard, rendered by
[`src/theme.js`](src/theme.js). The bot caches a server's design and language
for 60 seconds (`/api/bot/theme`); `/buy` refreshes it on every call. Both
files are generated from quickpay (`node scripts/sync-bot-theme.mjs` in the
quickpay repo) and a quickpay test fails while they differ.

## Role sync

The dashboard's role picker is fed by the bot. It posts the server name and
every role in it (id, name, color, position, managed flag, permission bitfield
and the permissions the role is allowed in channel overwrites) plus the
position of its own highest role:

- once per server on startup, one server per second,
- when it joins a server,
- a few seconds after any role or channel is created, edited, moved or deleted,
  or the bot's own roles change (debounced per server, so dragging roles around
  sends one update).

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
- a channel's permission overwrite allows it any of those staff permissions,
- the bot lacks **Manage Roles**,
- the role sits at or above the bot's highest role, or the bot cannot read
  where its own role sits.

A permission bitfield it cannot read is treated as dangerous.

quickpay runs the same checks on the last synced roles before it hands a sale to
the bot. A role that fails there for anything but its position is left out and
the sale is delivered without it. A role above the bot's keeps the sale waiting,
checked again every 15 minutes.

**The quickpay bot role must sit above every role it sells** in Server
Settings, Roles. Discord refuses the grant otherwise, and the sale shows the
reason in the dashboard until the role is moved.

## Delivery loop

Payments are recorded by quickpay's Stripe webhook, not by the bot. Every 15
seconds the bot asks for paid but undelivered sales and hands them out:

1. Run the role safety checks and grant the role, if the product has one. A
   refusal is reported to the backend with a reason the seller can act on, and
   the sale is retried with a growing delay (2 minutes, doubling up to 15). The
   backend stops after 40 attempts; the seller can redeliver from the
   dashboard. A buyer who left the server is reported the same way.
2. Tell the backend the sale is delivered. For a timed role the reply carries
   the date the role ends.
3. DM the buyer: what they bought, the role and its end date, their code and
   the seller's message, with a **Receipt** button for the Stripe receipt and,
   when the seller issues invoices, an **Invoice (PDF)** button. The links come
   from `/api/bot/deliveries/documents` right after step 2; if quickpay or
   Stripe does not answer, the DM goes out without them. Closed DMs do not
   block delivery; the buyer can run `/purchases` to see it all.
4. Flip their original ephemeral checkout message to *"Payment complete"* if
   the interaction token is still alive (roughly 15 minutes), with the same
   receipt and invoice buttons. This also works
   after the message was changed to *"Payment canceled"*, because a canceled
   link can still be paid; only an expired link lets go of the message.

Receipt and invoice links are only ever sent to the buyer, in their DM and in
the ephemeral reply only they can see, never in a channel. Anyone holding such
a link can open the document, and the invoice carries the buyer's billing
details.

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
that unconfirmed sale leaves the role in place. If `grants.json` and its marker
`grants.json.used` are both missing, that is logged at startup and the bot
starts empty, so restore the file before starting the bot if it ever handed out
roles. If only `grants.json` is missing, or it cannot be read or parsed, the bot
pauses every delivery and role removal (checkout updates and notices keep going)
until the file is restored, or both files are deliberately removed, and the bot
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

The backend stops listing a held sale, so the bot keeps its own queue of these
removals in `data/removals.json`. If Discord fails (a 5xx, a timeout, missing
permissions), the removal is retried on later polls with a growing delay (1
minute, doubling up to 1 hour), also after a restart. It is dropped, with a log
line, when the bot is no longer in the server, the role was deleted, the buyer
left, the sale is listed for delivery again (a won dispute), another sale for
the same buyer and role is being delivered, or after 30 days of failures.

## Subscriptions

A product with `kind: "subscription"` is listed with its price per month and,
when it has one, per year; the menu then offers it twice, the yearly entry with
the value `<id>:year`, and the checkout request carries `interval`. Its sales
come through the normal delivery loop with a `subscription` object: the DM says
the role stays while the subscription is active and when the next payment is
due, and carries a **Manage subscription** button next to the receipt. A renewal
while the buyer still holds the role arrives with `silent: true` and is
confirmed without a DM.

**Manage subscription** (custom id `qp_sub:<id>`, in the DM, the confirmation
and `/subscriptions`) asks `/api/bot/subscriptions/portal` for a Stripe
customer portal link, which only the member who subscribed gets, and answers
privately with an **Open Stripe** button that works for a few minutes. It also
works from an old DM. Revocations of subscription roles carry
`subscription: "ended"` or `"payment_failed"`, and the DM says which.

## Role removal

Timed roles and refunded purchases come back from the same poll as
revocations. For each one the bot removes the role if the buyer is still in the
server and still has it, then tells the backend. A buyer who left or a role
that was deleted counts as done. If Discord refuses (role order or missing
Manage Roles), the reason is reported and the backend tries again an hour
later. If the bot is no longer in the server, the same happens for 7 days
(tracked in `data/removals.json`); after that the bot logs that it gave up and
tells the backend the removal is finished, so it stops coming back. If the bot
is added back later, remove that role by hand. The buyer gets a short DM saying their access ended, that the purchase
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
never sent twice. If that file is damaged, it is moved aside to
`notices.json.corrupt-<time>`, every sent record that can still be read from it
is kept, and a warning is logged.

`/purchases` shows a disputed order as disputed and hides its code until the
dispute closes, and an order reversed after a lost dispute without code or
role details.

## What the host provider must give you

- **A long running process**, not serverless. The bot keeps a gateway
  connection open and polls quickpay every 15 seconds, so Vercel or Lambda
  style hosting does not work. A VPS, a systemd unit, Docker, Railway or Fly.io
  with a volume all work.
- **Node 20 or 22**, or the ability to run a Docker image.
- **A persistent disk** for the data directory (default `data/`, in Docker
  `/app/data`). It must survive restarts, redeploys and image rebuilds. Losing it
  means the bot can no longer tell its own role grants from roles a buyer
  already had.
- **Exactly one instance.** No replicas, no autoscaling, no rolling or
  blue/green deployments that start the new version before the old one is
  stopped. A second process on the same data directory refuses to start (see
  [Single instance lock](#single-instance-lock)); a second process on a
  different disk is not detected and would send duplicate DMs.
- **Outbound HTTPS** to `discord.com`, `gateway.discord.gg` and your quickpay
  URL. No inbound port is needed, unless you turn on the health check.

## Pterodactyl

The Node.js egg runs `npm install` and then starts the file named in
`MAIN_FILE`. Its startup line compares `"${MAIN_FILE}" == "*.js"` with the
pattern in quotes, so it never matches and the egg always starts the bot
with `ts-node --esm`, not with plain `node`. The bot supports that: both
`src/index.js` and the root `index.js` start it once, whichever way they are
launched. The `fs.Stats constructor is deprecated` warning comes from ts-node
on recent Node versions and is harmless.

| Egg variable | Value |
|---|---|
| Docker image / Node version | Node 22 (20 also works) |
| `MAIN_FILE` | `src/index.js` (or `index.js`) |
| `AUTO_UPDATE` | `0`, unless the server folder is a git clone of this repo |
| `NODE_PACKAGES`, `UNNODE_PACKAGES` | empty |
| `NODE_ARGS` | empty |

Put `DISCORD_TOKEN`, `BOT_SECRET` and `QUICKPAY_API_URL` in `/home/container/.env`
(or in the egg's variables if it has them). Keep the existing `data/` folder:
the bot reads `data/grants.json` and `data/notices.json` from it and creates any
missing state file (`grants.json`, `notices.json`, `removals.json`,
`messages.json`) on start,
without touching files that exist.

To update, Stop the server, wait for `stopped, exit code 0` and Start it again
(Restart does the same). With `AUTO_UPDATE` at `1` in a git clone, the egg runs
`git pull` and `npm install` before every start, so that start runs the newest
`main`. Without it, pull first (`git pull` in the server folder) and then
restart.

A healthy start prints six numbered lines, the last one
`[start 6/6] Logged in as <bot>`. A configuration problem, a held lock or a
failed Discord login is printed and ends the process with exit code 1, so the
panel shows the reason instead of a silent stop. Use Stop in the panel
(SIGINT or SIGTERM) and wait for `stopped, exit code 0` before starting again.

## Discord setup

1. In the [Developer Portal](https://discord.com/developers/applications)
   create an application, open **Bot**, press **Reset Token** and keep the
   token for `DISCORD_TOKEN`.
2. No privileged intents. The bot only uses the `Guilds` gateway intent; leave
   Presence, Server Members and Message Content off.
3. Put the application id in quickpay as `DISCORD_BOT_CLIENT_ID`. The bot
   prints it on every start. Sellers add the bot from the quickpay dashboard,
   which asks for the `bot` scope (slash commands come with it) and one
   permission: **Manage Roles** (`268435456`, quickpay's
   `DISCORD_BOT_PERMISSIONS`). The invite returns the seller to
   `<quickpay>/dash/guilds/added`, so add that URL under OAuth2, Redirects of
   this application.
4. In each server, **the bot's role must sit ABOVE every role it sells** in
   Server Settings, Roles. Discord refuses to grant or remove a role at or above
   the bot's highest role. Drag the bot's role up after inviting it.

The bot needs nothing else: buyers talk to it through slash commands and it
answers with ephemeral replies and DMs, which need no channel permissions.

## Install and run with Node

```bash
git clone https://github.com/quick-systems/quickpay-bot.git
cd quickpay-bot
npm ci --omit=dev
cp .env.example .env    # fill in the three required values
npm start               # or: node src/index.js
```

`.env` is read from the repo root (next to `package.json`), whatever the
current directory is. Variables already set in the environment win over `.env`.

On a VPS, run it under systemd so it restarts on failure:

```ini
# /etc/systemd/system/quickpay-bot.service
[Unit]
Description=quickpay-bot
After=network-online.target
Wants=network-online.target

[Service]
User=quickpay
WorkingDirectory=/opt/quickpay-bot
ExecStart=/usr/bin/node src/index.js
Restart=on-failure
RestartSec=10
KillSignal=SIGTERM
TimeoutStopSec=30
Environment=SHUTDOWN_TIMEOUT_MS=25000

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now quickpay-bot
journalctl -u quickpay-bot -f
```

## Run with Docker

The image is `node:22-alpine`, runs as the unprivileged `node` user (uid 1000),
installs production dependencies only and contains no secrets. State lives in
the `/app/data` volume.

```bash
docker build -t quickpay-bot .

docker volume create quickpay-bot-data

docker run -d --name quickpay-bot \
  --restart unless-stopped \
  --env-file .env \
  -e HEALTH_PORT=8080 \
  -e SHUTDOWN_TIMEOUT_MS=25000 \
  --stop-timeout 30 \
  -v quickpay-bot-data:/app/data \
  quickpay-bot

docker logs -f quickpay-bot
```

`--env-file` takes plain `KEY=value` lines, so do not put quotes around values
in `.env`. If you bind mount a host directory instead of a named volume, make
it writable for uid 1000 first: `sudo chown -R 1000:1000 /srv/quickpay-bot-data`.

Docker Compose equivalent:

```yaml
services:
  quickpay-bot:
    build: .
    restart: unless-stopped
    env_file: .env
    environment:
      HEALTH_PORT: "8080"
      SHUTDOWN_TIMEOUT_MS: "25000"
    stop_grace_period: 30s
    volumes:
      - quickpay-bot-data:/app/data
    deploy:
      replicas: 1
volumes:
  quickpay-bot-data:
```

## Environment variables

| Variable | Required | Default | Purpose |
|---|---|---|---|
| `DISCORD_TOKEN` | yes | | Bot token from the Developer Portal. |
| `BOT_SECRET` | yes | | Shared secret; must match `BOT_SECRET` in the quickpay app, or every call is a 401. |
| `QUICKPAY_API_URL` | yes | | Base URL of the quickpay app. Must be `https://`; `http://` is only accepted for `localhost`, `127.0.0.1` and `[::1]`. |
| `DATA_DIR` | no | `data` | Directory for all state and the lock. Relative paths are resolved from the directory the bot is started in. Not needed when the bot runs in its own folder. |
| `BOT_STATE_FILE` | no | `data/grants.json` | Grant state. Relative paths are resolved from the directory the bot is started in. |
| `BOT_NOTICE_FILE` | no | `data/notices.json` | Sent notice log. Relative paths are resolved from the directory the bot is started in. |
| `HEALTH_PORT` | no | off | Turns on the HTTP health check on this port. |
| `HEALTH_HOST` | no | `0.0.0.0` | Address the health check listens on. |
| `SHUTDOWN_TIMEOUT_MS` | no | `7000` | How long a shutdown waits for work in progress (1000 to 600000). Keep it a few seconds below the host's stop timeout. |

A missing required variable, an invalid URL or an invalid number stops the bot
at startup with exit code 1 and a message that names the variable, never its
value. `data/removals.json`, `data/messages.json` and `data/bot.lock` always live in
`DATA_DIR`.

State paths work as in earlier versions: by default everything lives in
`data/` under the directory the bot is started in, so an update that keeps the
same folder keeps its state without any setting. Start the bot from its own
folder (the one with `package.json`).

## Persistent data

| File | What | If lost |
|---|---|---|
| `grants.json` (+ `grants.json.used`) | Which roles the bot added for which sale, kept until quickpay confirms the sale or the removal. | Refunds of sales granted but not yet confirmed can leave the role in place. Deliveries and role removals pause until you restore it or deliberately start empty (see Delivery loop). |
| `notices.json` | Account notices that were DMed but not yet acknowledged. | Such a notice may be DMed twice. |
| `removals.json` | Queued dispute role removals and servers the bot left. | A failed dispute removal is not retried. |
| `messages.json` | Delivery DMs that did not reach the buyer yet (sale, server and buyer IDs; never codes). They are retried for 3 days, also after a restart. | Those buyers get no DM and have to use `/purchases`. |
| `bot.lock` | Single instance lock. | Nothing; it is recreated. Do not copy it into backups. |

Every state write goes to a temp file, is flushed to disk with fsync, renamed
over the old file, and the directory is flushed too, so a crash or power loss
leaves either the old or the new version, never half a file. A damaged
`notices.json`, `removals.json` or `messages.json` is moved aside to
`<name>.corrupt-<time>` with a warning; a damaged `grants.json` is left in place
and pauses deliveries and role removals, as described above.

## Single instance lock

On start the bot creates `DATA_DIR/bot.lock` with an exclusive create, holding
its pid, host name and start time, and refreshes its timestamp every 30
seconds. A second start on the same data directory exits with code 1:

```
quickpay-bot cannot start: Another quickpay-bot instance holds /app/data/bot.lock (pid 7 on host 3f2a..., started ...). Only one instance may run per data directory. ...
```

The lock is removed on a clean stop. After a crash it is taken over
automatically when its pid is no longer running on the same host, or, from any
host or container, once its timestamp is more than 2 minutes old. So after a
hard kill of a container, a new container may exit a few times (and be
restarted by the restart policy) for up to 2 minutes before it starts. If the
bot ever notices its lock was deleted or taken by another process, it shuts
itself down with exit code 1.

Rolling deployments, blue/green deployments and more than one replica are
**not supported**. Always stop the old process before starting the new one.

## Check that it works

A healthy start logs, in this order:

```
[start 1/6] quickpay-bot 2.0.0 (commit 1a2b3c4) on Node v22..., pid 7, working directory /app
[start 2/6] configuration ok, quickpay API https://quickpay.kotelek.dev, data directory /app/data
[start 3/6] single instance lock /app/data/bot.lock held by pid 7 on 3f2a...
[start 4/6] state ready: /app/data/grants.json, /app/data/notices.json, /app/data/removals.json, /app/data/messages.json
health check listening on 0.0.0.0:8080/health
[start 5/6] logging in to Discord
gateway shard 0 ready
[start 6/6] Logged in as quickpay#1234 (application 123...), polling quickpay
Set DISCORD_BOT_CLIENT_ID=123... in quickpay so invites add THIS bot.
Registered 5 slash command(s).
```

The health check line only appears with `HEALTH_PORT` set. The commit is read
from the `.git` folder next to `package.json` and shows `unknown` without one
(for example in the Docker image), so the line proves which commit an update
pulled.

Then:

- `/help` in a server answers right away.
- `could not fetch deliveries: ...` repeating in the log means quickpay is
  unreachable or `BOT_SECRET` is wrong (`Request failed (401)`).
- With `HEALTH_PORT` set, `curl -s localhost:8080/health` returns `200` and
  `{"status":"ok","gateway_ready":true,"last_poll_at":"...","last_poll_age_seconds":3}`
  when the gateway is connected and the last successful quickpay poll is less
  than 5 minutes old, and `503` otherwise (`starting`, `degraded` or
  `stopping`). Only `/health` exists, for `GET` and `HEAD`. The Docker image's
  `HEALTHCHECK` calls `http://127.0.0.1:$HEALTH_PORT/health` when `HEALTH_PORT`
  is set (`docker inspect --format '{{.State.Health.Status}}' quickpay-bot`)
  and always reports healthy when it is not, so keep `HEALTH_HOST` at its
  default or on an address that includes the loopback interface.

Gateway drops are normal: discord.js reconnects by itself, and the bot logs
`gateway shard 0 disconnected`, `reconnecting` and `resumed`. Only an
invalidated session, a failed login or an uncaught exception stops the
process, with exit code 1, so the host restarts it. Calls to quickpay time out
after 10 seconds; reads are retried twice with a short backoff, writes only
when quickpay surely did not process them (connection refused, 429, 503). Logs carry sale, guild and notice
ids, never tokens, the secret, request headers or buyer names.

## Stop, restart and update

`SIGTERM` or `SIGINT` (Ctrl+C) stops polling, waits up to
`SHUTDOWN_TIMEOUT_MS` for the delivery in progress, flushes state, closes the
Discord connection, removes the lock and exits 0.

- Restart: `docker restart -t 30 quickpay-bot`, `sudo systemctl restart quickpay-bot`,
  or Ctrl+C and `npm start`.
- Update without losing data, always stop first, then start:

  ```bash
  # Node
  git pull
  npm ci --omit=dev
  sudo systemctl restart quickpay-bot

  # Docker
  git pull
  docker build -t quickpay-bot .
  docker stop -t 30 quickpay-bot && docker rm quickpay-bot
  docker run -d --name quickpay-bot ... -v quickpay-bot-data:/app/data quickpay-bot   # same flags as before
  ```

  Never point a new instance at the data directory while the old one runs, and
  never start the new version on a fresh, empty disk.

## Backup and restore

The data directory is small. Back it up at least daily and before every update.

```bash
# Node: stop for a fully consistent copy, or copy while running (each file is always complete)
tar czf quickpay-bot-data-$(date +%F).tgz --exclude=bot.lock -C /opt/quickpay-bot data

# Docker volume
docker run --rm -v quickpay-bot-data:/data:ro -v "$PWD":/backup alpine \
  tar czf /backup/quickpay-bot-data-$(date +%F).tgz --exclude=bot.lock -C /data .
```

Restore, always with the bot stopped:

```bash
# Node
sudo systemctl stop quickpay-bot
tar xzf quickpay-bot-data-2026-12-05.tgz -C /opt/quickpay-bot
sudo systemctl start quickpay-bot

# Docker volume
docker stop -t 30 quickpay-bot
docker run --rm -v quickpay-bot-data:/data -v "$PWD":/backup alpine \
  sh -c 'tar xzf /backup/quickpay-bot-data-2026-12-05.tgz -C /data && chown -R 1000:1000 /data'
docker start quickpay-bot
```

An older backup only knows the grants it had then; restore the newest one.

## Test purchase and refund (Stripe test mode)

Do this on a quickpay deployment that runs with Stripe **test** keys (staging,
or `npm run dev` of quickpay with `QUICKPAY_API_URL=http://localhost:3000`),
never against production, and with a test server you own.

1. Start the bot against that quickpay, invite it to the test server from the
   dashboard and drag its role above the role you will sell.
2. In the dashboard, connect a Stripe account in test mode for the server and
   create a product that grants a test role, with a delivery message or code.
3. As a normal member, run `/buy`, pick the product, open **Pay now** and pay
   with card `4242 4242 4242 4242`, any future expiry, any CVC.
4. Within about 15 seconds: the member gets the role, a DM with the details,
   the ephemeral reply turns into "Payment complete", and `/purchases` lists
   the order.
5. Refund the payment in the Stripe Dashboard (test mode, on the seller's
   connected account). Within a poll or two the role is removed and the member
   gets a DM that the purchase was refunded.
6. Optional dispute check: buy again with `4000 0000 0000 0259`, which Stripe
   turns into a dispute. The bot does not deliver a held sale and takes back a
   role it already added; the log shows `is held and was not delivered`.
7. Optional shutdown check: `docker stop -t 30 quickpay-bot` (or Ctrl+C) logs
   `shutting down (SIGTERM)` and `stopped, exit code 0`, and `bot.lock` is gone.

## Tests

```bash
npm test
```

Runs without Discord or quickpay: role safety, formatting, the delivery loop
with fakes, subscriptions, translations, the Bot design renderer, the buyer
legal note, the quickpay API client, durable state, the lock, config
validation, the health check, startup, and process tests that start two fake
bots on one data directory and stop one with `SIGTERM`.

## Deploying a quickpay update

The order matters:

1. Apply the quickpay migrations **before** any new code goes live. From the
   quickpay repo run `node scripts/migrate.mjs --status` (no migration may show
   as `changed`; it lists every pending one), then `node scripts/migrate.mjs`.
   The bot itself never touches the database.
2. Run `node scripts/refresh-subscription-status.mjs` in the quickpay repo, dry
   run first, then with `--commit`.
3. Deploy the quickpay website.
4. Restart the bot within 15 minutes of that deploy, with exactly one instance
   running: stop the old process before starting the new one. The new website
   holds every role delivery until the new bot has synced the server's roles,
   and only the new bot works through the revocation and notice queues.

Running a new bot against an old website breaks `/purchases`, role sync and
failure reports, since those endpoints do not exist there yet. Receipt and
invoice buttons simply stay away until the website has
`/api/bot/deliveries/documents`.

## The quick systems family

| Repo | What |
|---|---|
| [**quickpay**](https://github.com/quick-systems/quickpay) | Payments for Discord servers and websites. This bot's backend. |
| [**quickpay-bot**](https://github.com/quick-systems/quickpay-bot) | This repo. |
| [**quickshop**](https://github.com/quick-systems/quickshop) | A ready made storefront for Minecraft servers, on the same Stripe Connect plumbing. |
| [**minecraft-plugin**](https://github.com/quick-systems/minecraft-plugin) | The plugin for Spigot, Paper, Folia and Velocity that delivers paid quickshop orders in game. |
| [**quickshop-themes**](https://github.com/quick-systems/quickshop-themes) | Community themes for quickshop storefronts. |

## License

Proprietary. Copyright 2024 to 2026 [xKotelek](https://kotelek.dev). All rights
reserved.
