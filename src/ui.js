"use strict";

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
