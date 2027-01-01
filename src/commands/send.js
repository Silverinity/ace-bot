import {
  ChannelType,
  EmbedBuilder,
  PermissionFlagsBits,
  SlashCommandBuilder
} from "discord.js";

const sendCommand = new SlashCommandBuilder()
  .setName("send")
  .setDescription("Send a message or embed as Optimal Ace.")
  .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
  .addSubcommand((subcommand) =>
    subcommand
      .setName("message")
      .setDescription("Send a normal message.")
      .addStringOption((option) =>
        option
          .setName("content")
          .setDescription("The message to send.")
          .setRequired(true)
          .setMaxLength(2000)
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Where to send the message (defaults to this channel).")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("embed")
      .setDescription("Send a customised embed.")
      .addStringOption((option) =>
        option.setName("title").setDescription("Embed title.").setMaxLength(256)
      )
      .addStringOption((option) =>
        option.setName("description").setDescription("Main embed text.").setMaxLength(4096)
      )
      .addStringOption((option) =>
        option.setName("color").setDescription("Hex colour, e.g. #5865F2.").setMaxLength(7)
      )
      .addStringOption((option) =>
        option.setName("author").setDescription("Author name.").setMaxLength(256)
      )
      .addStringOption((option) =>
        option.setName("footer").setDescription("Footer text.").setMaxLength(2048)
      )
      .addStringOption((option) =>
        option.setName("image").setDescription("Large image URL.")
      )
      .addStringOption((option) =>
        option.setName("thumbnail").setDescription("Thumbnail image URL.")
      )
      .addStringOption((option) =>
        option.setName("url").setDescription("URL opened by clicking the title.")
      )
      .addBooleanOption((option) =>
        option.setName("timestamp").setDescription("Add the current timestamp.")
      )
      .addChannelOption((option) =>
        option
          .setName("channel")
          .setDescription("Where to send the embed (defaults to this channel).")
          .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement)
      )
  );

function isValidHttpUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

export default {
  data: sendCommand,

  async execute(interaction) {
    if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({
        content: "You need the Administrator permission to use this command.",
        ephemeral: true
      });
      return;
    }

    const channel = interaction.options.getChannel("channel") ?? interaction.channel;
    if (!channel?.isTextBased() || !channel.isSendable()) {
      await interaction.reply({
        content: "I can't send messages in that channel.",
        ephemeral: true
      });
      return;
    }

    const subcommand = interaction.options.getSubcommand();

    if (subcommand === "message") {
      const content = interaction.options.getString("content", true);
      await channel.send({ content, allowedMentions: { parse: [] } });
      await interaction.reply({
        content: `Message sent in ${channel}.`,
        ephemeral: true
      });
      return;
    }

    const title = interaction.options.getString("title");
    const description = interaction.options.getString("description");
    const colorInput = interaction.options.getString("color");
    const author = interaction.options.getString("author");
    const footer = interaction.options.getString("footer");
    const image = interaction.options.getString("image");
    const thumbnail = interaction.options.getString("thumbnail");
    const url = interaction.options.getString("url");
    const timestamp = interaction.options.getBoolean("timestamp") ?? false;

    if (!title && !description && !author && !footer && !image && !thumbnail) {
      await interaction.reply({
        content: "Add at least a title, description, author, footer, image, or thumbnail.",
        ephemeral: true
      });
      return;
    }

    if (colorInput && !/^#?[0-9a-fA-F]{6}$/.test(colorInput)) {
      await interaction.reply({
        content: "Colour must be a six-digit hex value, such as #5865F2.",
        ephemeral: true
      });
      return;
    }

    for (const [label, value] of [["Image", image], ["Thumbnail", thumbnail], ["Title URL", url]]) {
      if (value && !isValidHttpUrl(value)) {
        await interaction.reply({
          content: `${label} must be a valid HTTP or HTTPS URL.`,
          ephemeral: true
        });
        return;
      }
    }

    const embed = new EmbedBuilder();

    if (title) embed.setTitle(title);
    if (description) embed.setDescription(description);
    if (url) embed.setURL(url);
    if (author) embed.setAuthor({ name: author });
    if (footer) embed.setFooter({ text: footer });
    if (image) embed.setImage(image);
    if (thumbnail) embed.setThumbnail(thumbnail);
    if (colorInput) embed.setColor(parseInt(colorInput.replace("#", ""), 16));
    if (timestamp) embed.setTimestamp();

    await channel.send({ embeds: [embed] });
    await interaction.reply({
      content: `Embed sent in ${channel}.`,
      ephemeral: true
    });
  }
};
