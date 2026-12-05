"use strict";

const DANGEROUS_PERMISSIONS = {
  ADMINISTRATOR: 1n << 3n,
  KICK_MEMBERS: 1n << 1n,
  BAN_MEMBERS: 1n << 2n,
  MANAGE_CHANNELS: 1n << 4n,
  MANAGE_GUILD: 1n << 5n,
  VIEW_AUDIT_LOG: 1n << 7n,
  MANAGE_MESSAGES: 1n << 13n,
  MENTION_EVERYONE: 1n << 17n,
  MUTE_MEMBERS: 1n << 22n,
  DEAFEN_MEMBERS: 1n << 23n,
  MOVE_MEMBERS: 1n << 24n,
  MANAGE_NICKNAMES: 1n << 27n,
  MANAGE_ROLES: 1n << 28n,
  MANAGE_WEBHOOKS: 1n << 29n,
  MANAGE_GUILD_EXPRESSIONS: 1n << 30n,
  MANAGE_THREADS: 1n << 34n,
  MANAGE_EVENTS: 1n << 33n,
  MODERATE_MEMBERS: 1n << 40n,
  VIEW_CREATOR_MONETIZATION_ANALYTICS: 1n << 41n,
  MANAGE_GUILD_EXPRESSIONS_CREATE: 1n << 43n,
  MANAGE_EVENTS_CREATE: 1n << 44n,
  PRIORITY_SPEAKER: 1n << 8n,
  VIEW_GUILD_INSIGHTS: 1n << 19n,
  SET_VOICE_CHANNEL_STATUS: 1n << 48n,
  PIN_MESSAGES: 1n << 51n,
  BYPASS_SLOWMODE: 1n << 52n,
};

const LABELS = {
  ADMINISTRATOR: "Administrator",
  KICK_MEMBERS: "Kick Members",
  BAN_MEMBERS: "Ban Members",
  MANAGE_CHANNELS: "Manage Channels",
  MANAGE_GUILD: "Manage Server",
  VIEW_AUDIT_LOG: "View Audit Log",
  MANAGE_MESSAGES: "Manage Messages",
  MENTION_EVERYONE: "Mention @everyone",
  MUTE_MEMBERS: "Mute Members",
  DEAFEN_MEMBERS: "Deafen Members",
  MOVE_MEMBERS: "Move Members",
  MANAGE_NICKNAMES: "Manage Nicknames",
  MANAGE_ROLES: "Manage Roles",
  MANAGE_WEBHOOKS: "Manage Webhooks",
  MANAGE_GUILD_EXPRESSIONS: "Manage Expressions",
  MANAGE_THREADS: "Manage Threads",
  MANAGE_EVENTS: "Manage Events",
  MODERATE_MEMBERS: "Timeout Members",
  VIEW_CREATOR_MONETIZATION_ANALYTICS: "View Monetization Analytics",
  MANAGE_GUILD_EXPRESSIONS_CREATE: "Create Expressions",
  MANAGE_EVENTS_CREATE: "Create Events",
  PRIORITY_SPEAKER: "Priority Speaker",
  VIEW_GUILD_INSIGHTS: "View Server Insights",
  SET_VOICE_CHANNEL_STATUS: "Set Voice Channel Status",
  PIN_MESSAGES: "Pin Messages",
  BYPASS_SLOWMODE: "Bypass Slowmode",
};

const DANGEROUS_MASK = Object.values(DANGEROUS_PERMISSIONS).reduce((all, bit) => all | bit, 0n);

function toBits(permissions) {
  let value = permissions;
  if (value && typeof value === "object" && "bitfield" in value) value = value.bitfield;

  if (typeof value === "bigint") return value >= 0n ? value : DANGEROUS_MASK;
  if (typeof value === "number") {
    return Number.isSafeInteger(value) && value >= 0 ? BigInt(value) : DANGEROUS_MASK;
  }
  if (typeof value === "string" && /^\d{1,25}$/.test(value)) return BigInt(value);
  return DANGEROUS_MASK;
}

function dangerousPermissionNames(bitfield) {
  const bits = toBits(bitfield);
  return Object.entries(DANGEROUS_PERMISSIONS)
    .filter(([, bit]) => (bits & bit) === bit)
    .map(([key]) => LABELS[key] ?? key);
}

function channelOverwriteBits(guild, roleId) {
  let bits = 0n;
  const channels = guild?.channels?.cache;
  if (!channels) return bits;
  for (const channel of channels.values()) {
    const overwrite = channel?.permissionOverwrites?.cache?.get(roleId);
    if (overwrite) bits |= toBits(overwrite.allow);
  }
  return bits;
}

function shortList(names) {
  return names.slice(0, 3).join(", ") + (names.length > 3 ? ", ..." : "");
}

function roleProblem(role, botHighestPosition, guildId, overwriteBits = 0n) {
  if (!role) return "The role no longer exists in the server.";
  if (role.id === guildId) return "@everyone cannot be sold.";
  if (role.managed) return "This role is managed by an integration or bot and cannot be assigned.";

  const risky = dangerousPermissionNames(role.permissions);
  if (risky.length > 0) {
    return `This role has staff permissions (${shortList(risky)}), so it cannot be sold.`;
  }

  const inChannels = dangerousPermissionNames(overwriteBits);
  if (inChannels.length > 0) {
    return `This role has staff permissions in some channels (${shortList(inChannels)}), so it cannot be sold.`;
  }

  const position = Number(role.position);
  if (typeof botHighestPosition !== "number" || !Number.isFinite(botHighestPosition) || !Number.isFinite(position)) {
    return "The bot could not check where its role sits, so it did not hand this one out.";
  }
  if (position >= botHighestPosition) {
    return "The bot's role sits below this one, so it cannot hand it out. Drag the quickpay role above it in Server Settings, Roles.";
  }

  return null;
}

function describeError(error) {
  if (!error || typeof error !== "object") return String(error);
  const parts = [error.name || "Error"];
  if (error.code !== undefined) parts.push(`code=${error.code}`);
  if (error.status !== undefined) parts.push(`status=${error.status}`);
  if (error.method) parts.push(String(error.method));
  if (typeof error.url === "string") parts.push(error.url.replace(/\/interactions\/(\d+)\/[^/]+/g, "/interactions/$1/[token]").replace(/\/webhooks\/(\d+)\/[^/?]+/g, "/webhooks/$1/[token]"));
  parts.push(String(error.message || "").slice(0, 300));
  if (error.stack) parts.push(String(error.stack).split("\n").slice(1, 4).join(" | "));
  return parts.join(" ");
}

module.exports = {
  describeError,
  DANGEROUS_PERMISSIONS,
  DANGEROUS_MASK,
  channelOverwriteBits,
  dangerousPermissionNames,
  roleProblem,
};
