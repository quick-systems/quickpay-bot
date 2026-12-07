"use strict";

const { DEFAULT_BOT_THEME, storedBotTheme } = require("./theme");
const { botLocale } = require("./i18n");

const TTL_MS = 60_000;
const MAX_GUILDS = 500;

function createThemeCache({ api, ttlMs = TTL_MS, now = () => Date.now() } = {}) {
  const entries = new Map();
  const loading = new Map();

  function remember(guildId, theme, locale) {
    if (!guildId) return;
    if (entries.size >= MAX_GUILDS && !entries.has(guildId)) entries.delete(entries.keys().next().value);
    const stored = storedBotTheme(theme) ?? DEFAULT_BOT_THEME;
    entries.set(guildId, { theme: { ...stored, locale: botLocale(locale) }, at: now() });
  }

  async function load(guildId) {
    try {
      const data = await api(`/api/bot/theme?guild_id=${encodeURIComponent(guildId)}`);
      if (data && !data.error) remember(guildId, data.theme ?? null, data.locale);
    } catch {
      return;
    }
  }

  async function get(guildId) {
    if (!guildId) return DEFAULT_BOT_THEME;
    const entry = entries.get(guildId);
    if (entry && now() - entry.at < ttlMs) return entry.theme ?? DEFAULT_BOT_THEME;
    if (!loading.has(guildId)) loading.set(guildId, load(guildId).finally(() => loading.delete(guildId)));
    await loading.get(guildId);
    const fresh = entries.get(guildId) ?? entry;
    return fresh?.theme ?? DEFAULT_BOT_THEME;
  }

  return { get, remember, size: () => entries.size };
}

module.exports = { createThemeCache, TTL_MS };
