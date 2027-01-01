import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  ChannelType,
  PermissionFlagsBits,
  SlashCommandBuilder
} from "discord.js";

const warningsPath = join(process.cwd(), "data", "warnings.json");
let warningWriteQueue = Promise.resolve();

const command = new SlashCommandBuilder()
  .setName("moderation")
  .setDescription("Moderation tools for server staff.")
  .addSubcommand((subcommand) =>
    subcommand
      .setName("ban")
      .setDescription("Ban a member from the server.")
      .addUserOption((option) => option.setName("user").setDescription("Member to ban.").setRequired(true))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for the ban.").setMaxLength(500))
      .addIntegerOption((option) => option.setName("delete_days").setDescription("Days of recent messages to delete (0-7).").setMinValue(0).setMaxValue(7))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("unban")
      .setDescription("Unban a user by their Discord ID.")
      .addStringOption((option) => option.setName("user_id").setDescription("Discord user ID.").setRequired(true).setMinLength(17).setMaxLength(20))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for the unban.").setMaxLength(500))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("kick")
      .setDescription("Remove a member from the server.")
      .addUserOption((option) => option.setName("user").setDescription("Member to kick.").setRequired(true))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for the kick.").setMaxLength(500))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("timeout")
      .setDescription("Temporarily prevent a member from interacting.")
      .addUserOption((option) => option.setName("user").setDescription("Member to timeout.").setRequired(true))
      .addIntegerOption((option) => option.setName("minutes").setDescription("Timeout duration in minutes (1-40320).").setRequired(true).setMinValue(1).setMaxValue(40320))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for the timeout.").setMaxLength(500))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("untimeout")
      .setDescription("Remove a member's timeout.")
      .addUserOption((option) => option.setName("user").setDescription("Member to untimeout.").setRequired(true))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for removing the timeout.").setMaxLength(500))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("warn")
      .setDescription("Issue and save a warning for a member.")
      .addUserOption((option) => option.setName("user").setDescription("Member to warn.").setRequired(true))
      .addStringOption((option) => option.setName("reason").setDescription("Reason for the warning.").setRequired(true).setMaxLength(500))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("warnings")
      .setDescription("View a member's saved warnings.")
      .addUserOption((option) => option.setName("user").setDescription("Member whose warnings to view.").setRequired(true))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("clear")
      .setDescription("Delete between 1 and 100 recent messages.")
      .addIntegerOption((option) => option.setName("amount").setDescription("Number of messages to delete.").setRequired(true).setMinValue(1).setMaxValue(100))
      .addChannelOption((option) => option.setName("channel").setDescription("Channel to clear (defaults to this channel).").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("lock")
      .setDescription("Prevent @everyone from sending messages in a channel.")
      .addChannelOption((option) => option.setName("channel").setDescription("Channel to lock (defaults to this channel).").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  )
  .addSubcommand((subcommand) =>
    subcommand
      .setName("unlock")
      .setDescription("Allow @everyone to send messages in a channel.")
      .addChannelOption((option) => option.setName("channel").setDescription("Channel to unlock (defaults to this channel).").addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement))
  );

const permissions = {
  ban: PermissionFlagsBits.BanMembers,
  unban: PermissionFlagsBits.BanMembers,
  kick: PermissionFlagsBits.KickMembers,
  timeout: PermissionFlagsBits.ModerateMembers,
  untimeout: PermissionFlagsBits.ModerateMembers,
  warn: PermissionFlagsBits.ManageMessages,
  warnings: PermissionFlagsBits.ManageMessages,
  clear: PermissionFlagsBits.ManageMessages,
  lock: PermissionFlagsBits.ManageChannels,
  unlock: PermissionFlagsBits.ManageChannels
};

async function readWarnings() {
  try {
    return JSON.parse(await readFile(warningsPath, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function saveWarning(guildId, userId, entry) {
  const operation = warningWriteQueue.then(async () => {
    const data = await readWarnings();
    data[guildId] ??= {};
    data[guildId][userId] ??= [];
    data[guildId][userId].push(entry);
    await mkdir(dirname(warningsPath), { recursive: true });
    await writeFile(warningsPath, JSON.stringify(data, null, 2) + "\n", "utf8");
    return data[guildId][userId].length;
  });
  warningWriteQueue = operation.catch(() => {});
  return operation;
}

function safeReason(reason, fallback = "No reason provided.") {
  return reason?.trim() || fallback;
}

function isDiscordId(value) {
  return /^\d{17,20}$/.test(value);
}

export default {
  data: command,

  async execute(interaction) {
    const action = interaction.options.getSubcommand();
    const requiredPermission = permissions[action];

    if (!interaction.memberPermissions?.has(requiredPermission)) {
      await interaction.reply({
        content: "You don't have the server permission required for this action.",
        ephemeral: true
      });
      return;
    }

    const botMember = interaction.guild.members.me;
    if (!botMember?.permissions.has(requiredPermission)) {
      await interaction.reply({
        content: "Optimal Ace is missing the required server permission for this action.",
        ephemeral: true
      });
      return;
    }

    const reason = safeReason(interaction.options.getString("reason"));
    const user = interaction.options.getUser("user");

    if (["ban", "kick", "timeout", "untimeout", "warn"].includes(action)) {
      if (user.id === interaction.user.id) {
        await interaction.reply({ content: "You can't use this action on yourself.", ephemeral: true });
        return;
      }
      if (user.id === interaction.client.user.id) {
        await interaction.reply({ content: "I can't use this action on myself.", ephemeral: true });
        return;
      }
    }

    if (action === "ban") {
      const member = await interaction.guild.members.fetch(user.id).catch(() => null);
      if (member && !member.bannable) {
        await interaction.reply({ content: "I can't ban that member. Check the bot's role position and permissions.", ephemeral: true });
        return;
      }
      const deleteDays = interaction.options.getInteger("delete_days") ?? 0;
      await interaction.guild.members.ban(user.id, { reason, deleteMessageSeconds: deleteDays * 86400 });
      await interaction.reply({ content: `Banned **${user.tag}**. Reason: ${reason}`, ephemeral: true });
      return;
    }

    if (action === "unban") {
      const userId = interaction.options.getString("user_id", true);
      if (!isDiscordId(userId)) {
        await interaction.reply({ content: "Enter a valid Discord user ID.", ephemeral: true });
        return;
      }
      await interaction.guild.members.unban(userId, reason);
      await interaction.reply({ content: `Unbanned user \`${userId}\`.`, ephemeral: true });
      return;
    }

    if (action === "kick" || action === "timeout" || action === "untimeout") {
      const member = await interaction.guild.members.fetch(user.id).catch(() => null);
      if (!member) {
        await interaction.reply({ content: "That user isn't currently a member of this server.", ephemeral: true });
        return;
      }

      if (action === "kick") {
        if (!member.kickable) {
          await interaction.reply({ content: "I can't kick that member. Check role hierarchy and bot permissions.", ephemeral: true });
          return;
        }
        await member.kick(reason);
        await interaction.reply({ content: `Kicked **${user.tag}**. Reason: ${reason}`, ephemeral: true });
        return;
      }

      if (action === "timeout") {
        if (!member.moderatable) {
          await interaction.reply({ content: "I can't timeout that member. Check role hierarchy and bot permissions.", ephemeral: true });
          return;
        }
        const minutes = interaction.options.getInteger("minutes", true);
        await member.timeout(minutes * 60 * 1000, reason);
        await interaction.reply({ content: `Timed out **${user.tag}** for **${minutes} minute(s)**. Reason: ${reason}`, ephemeral: true });
        return;
      }

      if (!member.moderatable) {
        await interaction.reply({ content: "I can't remove that member's timeout. Check role hierarchy and bot permissions.", ephemeral: true });
        return;
      }
      await member.timeout(null, reason);
      await interaction.reply({ content: `Removed **${user.tag}**'s timeout.`, ephemeral: true });
      return;
    }

    if (action === "warn") {
      const member = await interaction.guild.members.fetch(user.id).catch(() => null);
      if (!member) {
        await interaction.reply({ content: "That user is not currently a member of this server.", ephemeral: true });
        return;
      }
      const count = await saveWarning(interaction.guildId, user.id, {
        reason: interaction.options.getString("reason", true).trim(),
        moderatorId: interaction.user.id,
        timestamp: new Date().toISOString()
      });
      await interaction.reply({ content: `Warned **${user.tag}**. They now have **${count}** saved warning(s). Reason: ${interaction.options.getString("reason", true)}`, ephemeral: true });
      return;
    }

    if (action === "warnings") {
      const target = interaction.options.getUser("user", true);
      const data = await readWarnings();
      const entries = data[interaction.guildId]?.[target.id] ?? [];
      if (entries.length === 0) {
        await interaction.reply({ content: `**${target.tag}** has no saved warnings.`, ephemeral: true });
        return;
      }
      const recent = entries.slice(-5).reverse();
      const lines = recent.map((entry, index) =>
        `**${entries.length - index}.** ${entry.reason.slice(0, 250)}\nModerator: <@${entry.moderatorId}> · <t:${Math.floor(new Date(entry.timestamp).getTime() / 1000)}:R>`
      );
      await interaction.reply({
        content: `**Warnings for ${target.tag}** · ${entries.length} total\n\n${lines.join("\n\n")}`,
        allowedMentions: { parse: [] },
        ephemeral: true
      });
      return;
    }

    if (action === "clear") {
      const channel = interaction.options.getChannel("channel") ?? interaction.channel;
      if (!channel?.isTextBased() || typeof channel.bulkDelete !== "function") {
        await interaction.reply({ content: "That channel doesn't support bulk message deletion.", ephemeral: true });
        return;
      }
      const amount = interaction.options.getInteger("amount", true);
      const deleted = await channel.bulkDelete(amount, true);
      await interaction.reply({
        content: `Deleted **${deleted.size}** recent message(s) in ${channel}. Messages older than 14 days are skipped by Discord.`,
        ephemeral: true
      });
      return;
    }

    if (action === "lock" || action === "unlock") {
      const channel = interaction.options.getChannel("channel") ?? interaction.channel;
      if (!channel?.isTextBased() || !channel.permissionOverwrites) {
        await interaction.reply({ content: "That channel can't be locked with this command.", ephemeral: true });
        return;
      }
      const sendMessages = action === "lock" ? false : null;
      await channel.permissionOverwrites.edit(interaction.guild.roles.everyone, {
        SendMessages: sendMessages
      }, { reason: `${action === "lock" ? "Channel locked" : "Channel unlocked"} by ${interaction.user.tag}` });
      await interaction.reply({
        content: action === "lock"
          ? `Locked ${channel} for @everyone.`
          : `Removed the @everyone send-message override in ${channel}.`,
        ephemeral: true
      });
    }
  }
};
