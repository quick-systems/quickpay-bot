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

const VIOLET = 0xb66dff;
const RED = 0xed4245;
const GREEN = 0x2dd4a7;

const V2 = MessageFlags.IsComponentsV2;

function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

function divider(large = false) {
  return new SeparatorBuilder()
    .setDivider(true)
    .setSpacing(large ? SeparatorSpacingSize.Large : SeparatorSpacingSize.Small);
}

function gap() {
  return new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small);
}

const MAX_BUTTON_URL = 512;

function linkSection(body, { label, url }) {
  if (url.length > MAX_BUTTON_URL) return text(`${body}\n\n**[${label}](${url})**`);

  return new SectionBuilder()
    .addTextDisplayComponents(text(body))
    .setButtonAccessory(new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url));
}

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

function message(container) {
  return { components: [container], flags: V2 };
}

function ephemeral(container) {
  return { components: [container], flags: V2 | MessageFlags.Ephemeral };
}

function errorPanel(body, title = "Something went wrong") {
  return panel([`### ${title}`, divider(), body], { color: RED });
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
