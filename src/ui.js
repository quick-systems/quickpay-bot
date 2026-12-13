"use strict";

const {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ContainerBuilder,
  MediaGalleryBuilder,
  MediaGalleryItemBuilder,
  MessageFlags,
  SectionBuilder,
  SeparatorBuilder,
  SeparatorSpacingSize,
  TextDisplayBuilder,
  ThumbnailBuilder,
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

function linkSection(body, { label, url, emoji = null }) {
  if (url.length > MAX_BUTTON_URL) return text(`${body}\n\n**[${label}](${url})**`);

  const button = new ButtonBuilder().setStyle(ButtonStyle.Link).setLabel(label).setURL(url);
  if (emoji) button.setEmoji(emoji);
  return new SectionBuilder().addTextDisplayComponents(text(body)).setButtonAccessory(button);
}

function actionSection(body, { label, customId }) {
  const button = new ButtonBuilder().setStyle(ButtonStyle.Secondary).setLabel(label).setCustomId(customId);
  return new SectionBuilder().addTextDisplayComponents(text(body)).setButtonAccessory(button);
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
    else if (component instanceof MediaGalleryBuilder) container.addMediaGalleryComponents(component);
    else throw new TypeError(`panel(): unsupported component ${component?.constructor?.name}`);
  }

  return container;
}

const NO_PINGS = Object.freeze({ parse: [] });

function message(container) {
  return { components: [container], flags: V2, allowedMentions: NO_PINGS };
}

function ephemeral(container) {
  return { components: [container], flags: V2 | MessageFlags.Ephemeral, allowedMentions: NO_PINGS };
}

function fromRender(rendered, { menu = null } = {}) {
  const blocks = [];
  for (const block of rendered.blocks) {
    if (block.type === "divider") blocks.push(divider());
    else if (block.type === "gap") blocks.push(gap());
    else if (block.type === "text") blocks.push(text(block.text));
    else if (block.type === "banner") blocks.push(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(block.url)));
    else if (block.type === "section") {
      blocks.push(new SectionBuilder().addTextDisplayComponents(text(block.text)).setThumbnailAccessory(new ThumbnailBuilder().setURL(block.thumbnail)));
    } else if (block.type === "link") blocks.push(linkSection(block.text, { label: block.label, url: block.url, emoji: block.emoji }));
    else if (block.type === "action") blocks.push(actionSection(block.text, { label: block.label, customId: block.customId }));
    else if (block.type === "select" && menu) blocks.push(row(menu.setPlaceholder(block.placeholder)));
  }
  return panel(blocks, { color: rendered.color });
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
  actionSection,
  row,
  panel,
  message,
  ephemeral,
  errorPanel,
  fromRender,
};
