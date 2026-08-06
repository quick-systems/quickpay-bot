"use strict";

/**
 * Components V2 message building.
 *
 * Discord's newer component set replaces embeds: a Container is the coloured
 * card, and everything inside it is a real component (text, separators,
 * sections with a button on the right, action rows). Every message built here
 * must carry `MessageFlags.IsComponentsV2`, which is what `message()` and
 * `ephemeral()` add — a V2 message may not also set `content` or `embeds`, and
 * the flag cannot be added to a message that was created without it.
 */

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
} = require("discord.js");

/** Brand violet, carried over from the site's accent. */
const VIOLET = 0xb66dff;
const RED = 0xed4245;
const GREEN = 0x2dd4a7;

const V2 = MessageFlags.IsComponentsV2;

/** A text component. Full Discord markdown, including `##` and `-#` subtext. */
function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

/** A visible rule between blocks. */
function divider(large = false) {
  return new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

/** Blank vertical space, no rule — for grouping lines that belong together. */
function gap() {
  return new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small);
}

/** Discord rejects a link button whose URL is longer than this. */
const MAX_BUTTON_URL = 512;

/**
 * Text with a link button pinned to its right.
 *
 * Stripe's hosted checkout URLs carry a long `#fid…` fragment and can run past
 * Discord's 512 character button limit, which the API rejects outright. When
 * the URL does not fit, the link is rendered inline as markdown instead so the
 * buyer still gets something clickable.
 */
function linkSection(body, { label, url }) {
  if (url.length > MAX_BUTTON_URL) return text(`${body}\n\n**[${label}](${url})**`);

  return new SectionBuilder()
    .addTextDisplayComponents(text(body))
    .setButtonAccessory(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url));
}

/** Wraps a single component in the action row the API requires. */
function row(component) {
  return new ActionRowBuilder().addComponents(component);
}

/**
 * Builds the coloured card. `blocks` is a flat list of components; strings are
 * shorthand for a text component and `null` entries are skipped, so callers can
 * inline conditionals without filtering first.
 */
function panel(blocks, { color = VIOLET } = {}) {
  const container = new ContainerBuilder().setAccentColor(color);

  for (const block of blocks) {
    if (!block) continue;
    const component = typeof block === "string" ? text(block) : block;

    if (component instanceof TextDisplayBuilder) container.addTextDisplayComponents(component);
    else if (component instanceof SeparatorBuilder) container.addSeparatorComponents(component);
    else if (component instanceof SectionBuilder) container.addSectionComponents(component);
    else if (component instanceof ActionRowBuilder) container.addActionRowComponents(component);
    else throw new TypeError(`panel(): unsupported component ${component?.constructor?.name}`);
  }

  return container;
}

/** Message payload for a V2 container. */
function message(container) {
  return { components: [container], flags: V2 };
}

/** Same, only the caller sees it. Ephemeral is not valid on a DM or an edit. */
function ephemeral(container) {
  return { components: [container], flags: V2 | MessageFlags.Ephemeral };
}

/** Red card for a failure the user needs to read. */
function errorPanel(body) {
  return panel([`### Something went wrong`, divider(), body], { color: RED });
}

module.exports = {
  VIOLET,
  RED,
  GREEN,
  V2,
  MAX_BUTTON_URL,
  text,
  divider,
  gap,
  linkSection,
  row,
  panel,
  message,
  ephemeral,
  errorPanel,
};
