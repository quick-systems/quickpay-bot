"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { PermissionsBitField, PermissionFlagsBits } = require("discord.js");

const { DANGEROUS_PERMISSIONS, dangerousPermissionNames, roleProblem } = require("../src/safety");

const GUILD = "100000000000000001";
const BOT_POSITION = 10;

function role(overrides = {}) {
  return {
    id: "200000000000000002",
    name: "Supporter",
    position: 3,
    managed: false,
    permissions: new PermissionsBitField([PermissionFlagsBits.SendMessages, PermissionFlagsBits.ViewChannel]),
    ...overrides,
  };
}

test("dangerousPermissionNames is empty for a cosmetic bitfield", () => {
  const bits = PermissionFlagsBits.SendMessages | PermissionFlagsBits.ViewChannel | PermissionFlagsBits.AddReactions;
  assert.deepEqual(dangerousPermissionNames(bits), []);
  assert.deepEqual(dangerousPermissionNames(bits.toString()), []);
  assert.deepEqual(dangerousPermissionNames(0), []);
  assert.deepEqual(dangerousPermissionNames("0"), []);
});

test("dangerousPermissionNames names each staff permission", () => {
  assert.deepEqual(dangerousPermissionNames(PermissionFlagsBits.Administrator), ["Administrator"]);
  assert.deepEqual(
    dangerousPermissionNames((PermissionFlagsBits.BanMembers | PermissionFlagsBits.ManageRoles).toString()),
    ["Ban Members", "Manage Roles"]
  );
  assert.deepEqual(dangerousPermissionNames(new PermissionsBitField(PermissionFlagsBits.ModerateMembers)), [
    "Timeout Members",
  ]);
});

test("dangerous bits match discord.js flags", () => {
  assert.equal(DANGEROUS_PERMISSIONS.ADMINISTRATOR, PermissionFlagsBits.Administrator);
  assert.equal(DANGEROUS_PERMISSIONS.MANAGE_ROLES, PermissionFlagsBits.ManageRoles);
  assert.equal(DANGEROUS_PERMISSIONS.MANAGE_GUILD, PermissionFlagsBits.ManageGuild);
  assert.equal(DANGEROUS_PERMISSIONS.MODERATE_MEMBERS, PermissionFlagsBits.ModerateMembers);
});

test("an unreadable bitfield is treated as fully dangerous", () => {
  const all = Object.keys(DANGEROUS_PERMISSIONS).length;
  for (const value of ["not a number", "-8", "1.5", 1.5, -1, null, undefined, {}, [], -1n]) {
    assert.equal(dangerousPermissionNames(value).length, all, `value ${String(value)}`);
  }
});

test("roleProblem allows a plain cosmetic role below the bot", () => {
  assert.equal(roleProblem(role(), BOT_POSITION, GUILD), null);
  assert.equal(roleProblem(role({ permissions: "0" }), BOT_POSITION, GUILD), null);
});

test("roleProblem refuses an administrator role", () => {
  const problem = roleProblem(role({ permissions: PermissionFlagsBits.Administrator }), BOT_POSITION, GUILD);
  assert.match(problem, /staff permissions \(Administrator\)/);
});

test("roleProblem lists at most three permissions", () => {
  const bits =
    PermissionFlagsBits.KickMembers |
    PermissionFlagsBits.BanMembers |
    PermissionFlagsBits.ManageChannels |
    PermissionFlagsBits.ManageGuild;
  const problem = roleProblem(role({ permissions: bits }), BOT_POSITION, GUILD);
  assert.match(problem, /\(Kick Members, Ban Members, Manage Channels, \.\.\.\)/);
});

test("roleProblem refuses a managed role", () => {
  assert.match(roleProblem(role({ managed: true }), BOT_POSITION, GUILD), /managed by an integration/);
});

test("roleProblem refuses @everyone", () => {
  assert.match(roleProblem(role({ id: GUILD, position: 0 }), BOT_POSITION, GUILD), /@everyone/);
});

test("roleProblem refuses a missing role", () => {
  assert.match(roleProblem(null, BOT_POSITION, GUILD), /no longer exists/);
});

test("roleProblem refuses a role at or above the bot", () => {
  assert.match(roleProblem(role({ position: BOT_POSITION }), BOT_POSITION, GUILD), /sits below this one/);
  assert.match(roleProblem(role({ position: BOT_POSITION + 5 }), BOT_POSITION, GUILD), /sits below this one/);
  assert.equal(roleProblem(role({ position: BOT_POSITION - 1 }), BOT_POSITION, GUILD), null);
});

test("roleProblem refuses when the bot position is unknown", () => {
  assert.notEqual(roleProblem(role(), undefined, GUILD), null);
  assert.notEqual(roleProblem(role(), Number.NaN, GUILD), null);
});

test("roleProblem refuses an unreadable bitfield", () => {
  assert.match(roleProblem(role({ permissions: "garbage" }), BOT_POSITION, GUILD), /staff permissions/);
});

test("no message contains an em dash", () => {
  const cases = [
    roleProblem(null, BOT_POSITION, GUILD),
    roleProblem(role({ id: GUILD }), BOT_POSITION, GUILD),
    roleProblem(role({ managed: true }), BOT_POSITION, GUILD),
    roleProblem(role({ permissions: PermissionFlagsBits.Administrator }), BOT_POSITION, GUILD),
    roleProblem(role({ position: 99 }), BOT_POSITION, GUILD),
  ];
  for (const text of cases) assert.ok(!text.includes(String.fromCharCode(0x2014)), text);
});

test("channel overwrites with staff permissions block the sale", () => {
  const { channelOverwriteBits } = require("../src/safety");
  const role = { id: "22", position: 1, managed: false, permissions: 0n };
  const overwrite = (allow) => ({ permissionOverwrites: { cache: new Map([["22", { allow: { bitfield: allow } }]]) } });
  const guild = { channels: { cache: new Map([["c1", overwrite(1n << 10n)], ["c2", overwrite(1n << 13n)]]) } };
  const bits = channelOverwriteBits(guild, "22");
  assert.match(roleProblem(role, 5, "1", bits), /in some channels/);
  assert.equal(roleProblem(role, 5, "1", channelOverwriteBits({ channels: { cache: new Map([["c1", overwrite(1n << 10n)]]) } }, "22")), null);
  assert.equal(channelOverwriteBits({}, "22"), 0n);
});

test("newer moderation permissions are treated as staff", () => {
  for (const bit of [8n, 19n, 48n, 51n, 52n]) {
    assert.ok(dangerousPermissionNames(1n << bit).length > 0, `bit ${bit}`);
  }
});

test("error logs drop interaction tokens and request bodies", () => {
  const { describeError } = require("../src/safety");
  const error = Object.assign(new Error("Unknown interaction"), {
    name: "DiscordAPIError[10062]",
    code: 10062,
    status: 404,
    method: "POST",
    url: "https://discord.com/api/v10/interactions/123456789/aW50ZXJhY3Rpb246c2VjcmV0/callback",
    requestBody: { json: { data: { content: "Your code: SECRET-CODE-1234" } } },
  });
  const line = describeError(error);
  assert.match(line, /code=10062/);
  assert.doesNotMatch(line, /aW50ZXJhY3Rpb246c2VjcmV0/);
  assert.doesNotMatch(line, /SECRET-CODE-1234/);
  assert.equal(describeError("plain"), "plain");
  assert.match(describeError(Object.assign(new Error("x"), { url: "https://discord.com/api/v10/webhooks/1/tok123/messages/@original" })), /webhooks\/1\/\[token\]/);
});
