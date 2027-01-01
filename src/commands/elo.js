import fs from "node:fs/promises";
import path from "node:path";
import { ChannelType, EmbedBuilder, PermissionFlagsBits, SlashCommandBuilder } from "discord.js";

const DATA_DIR = path.join(process.cwd(), "data");
const DATA_FILE = path.join(DATA_DIR, "elo.json");
const STARTING_ELO = 1000;
const K_FACTOR = 32;
let writeQueue = Promise.resolve();

function emptyGuildData() {
  return { config: { staffRoleId: null, resultsChannelId: null, activityChannelId: null }, teams: {}, matches: [] };
}

async function loadDatabase() {
  try {
    const parsed = JSON.parse(await fs.readFile(DATA_FILE, "utf8"));
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch (error) {
    if (error.code === "ENOENT") return {};
    throw error;
  }
}

async function saveDatabase(database) {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const temporary = DATA_FILE + ".tmp";
  await fs.writeFile(temporary, JSON.stringify(database, null, 2) + "\n", "utf8");
  await fs.rename(temporary, DATA_FILE);
}

async function mutateGuild(guildId, callback) {
  const operation = writeQueue.then(async () => {
    const database = await loadDatabase();
    if (!database[guildId]) database[guildId] = emptyGuildData();
    const result = await callback(database[guildId]);
    await saveDatabase(database);
    return result;
  });
  writeQueue = operation.catch(() => {});
  return operation;
}

async function readGuild(guildId) {
  await writeQueue;
  const database = await loadDatabase();
  return database[guildId] || emptyGuildData();
}

function cleanName(value) {
  return value.trim().replace(/\s+/g, " ");
}

function makeTeamId(teams) {
  let id;
  do { id = "OA" + Math.random().toString(36).slice(2, 8).toUpperCase(); } while (teams[id]);
  return id;
}

function findTeam(guild, input) {
  const value = input.trim();
  if (guild.teams[value]) return guild.teams[value];
  const lower = value.toLocaleLowerCase();
  return Object.values(guild.teams).find(team => team.name.toLocaleLowerCase() === lower) || null;
}

function requireStaff(interaction, guild) {
  if (interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) return;
  const roleId = guild.config.staffRoleId;
  const roles = interaction.member?.roles;
  const hasRole = Boolean(roleId && (roles?.cache?.has(roleId) || (Array.isArray(roles) && roles.includes(roleId))));
  if (hasRole) return;
  throw new Error(roleId
    ? "You need the configured ELO staff role or Administrator permission."
    : "ELO staff access is not configured. An administrator must run /elo config first.");
}

function rosterCounts(team) {
  const roster = team.roster || [];
  return {
    starters: roster.filter(player => player.slot === "starter").length,
    substitutes: roster.filter(player => player.slot === "substitute").length
  };
}

function rosterText(team) {
  const roster = team.roster || [];
  const starters = roster.filter(player => player.slot === "starter");
  const substitutes = roster.filter(player => player.slot === "substitute");
  const format = players => players.length
    ? players.map((player, index) => (index + 1) + ". <@" + player.userId + ">").join("\n")
    : "Empty";
  return "**Starters (4 max)**\n" + format(starters) +
    "\n\n**Substitutes (2 max)**\n" + format(substitutes);
}

function ratingChange(ratingA, ratingB, scoreA) {
  const expectedA = 1 / (1 + Math.pow(10, (ratingB - ratingA) / 400));
  return Math.round(K_FACTOR * (scoreA - expectedA));
}

function signed(value) {
  return value > 0 ? "+" + value : String(value);
}

function findTeamOrThrow(guild, input) {
  const team = findTeam(guild, input);
  if (!team) throw new Error("Team not found. Use its exact name or team ID.");
  return team;
}

async function sendTeamActivity(interaction, channelId, action, team, player, slot = null) {
  if (!channelId) return { sent: false, reason: "No team activity channel is configured." };
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || !channel.send) {
    return { sent: false, reason: "The configured team activity channel is missing or cannot receive messages." };
  }
  const description = action === "signed"
    ? player.toString() + " was signed to **" + team.name + "** as a **" + slot + "**."
    : player.toString() + " was removed from **" + team.name + "**.";
  const embed = new EmbedBuilder()
    .setColor(team.color || 0x5865F2)
    .setTitle(action === "signed" ? "Player Signed" : "Player Un-signed")
    .setDescription(description)
    .addFields(
      { name: "Team", value: team.name, inline: true },
      { name: "Player", value: player.tag || player.username, inline: true },
      ...(slot ? [{ name: "Roster position", value: slot === "starter" ? "Starter" : "Substitute", inline: true }] : [])
    )
    .setFooter({ text: "Optimal Ace • Team roster activity" })
    .setTimestamp();
  await channel.send({ embeds: [embed] });
  return { sent: true };
}

async function ensureTeamRole(interaction, team) {
  if (!interaction.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
    throw new Error("The bot needs the Manage Roles permission to manage team roles.");
  }
  if (team.roleId) {
    const existing = await interaction.guild.roles.fetch(team.roleId).catch(() => null);
    if (!existing) throw new Error("This team's Discord role no longer exists. An administrator must repair the team role before signing players.");
    return existing;
  }
  const role = await interaction.guild.roles.create({
    name: team.name,
    color: team.color || 0x5865F2,
    reason: "Create missing team role for Optimal Ace ELO"
  });
  await mutateGuild(interaction.guildId, current => {
    const latest = findTeamOrThrow(current, team.id);
    latest.roleId = role.id;
    if (!latest.color) latest.color = 0x5865F2;
  });
  team.roleId = role.id;
  return role;
}

async function sendResultAnnouncement(interaction, match, channelId) {
  if (!channelId) return { sent: false, reason: "No results channel is configured." };
  const channel = await interaction.guild.channels.fetch(channelId).catch(() => null);
  if (!channel || !channel.isTextBased() || !channel.send) {
    return { sent: false, reason: "The configured results channel is missing or cannot receive messages." };
  }
  const outcome = match.draw ? "Draw" :
    match.winnerTeamId === match.teamAId ? match.teamAName + " won" : match.teamBName + " won";
  const embed = new EmbedBuilder()
    .setColor(match.draw ? 0xD6A84B : 0x5865F2)
    .setTitle("PUBG Mobile — Match #" + match.number + " Result")
    .setDescription("**" + match.teamAName + "** vs **" + match.teamBName + "**\nResult: **" + outcome + "**")
    .addFields(
      { name: match.teamAName, value: match.teamABefore + " → **" + match.teamAAfter + "** (" + signed(match.teamAChange) + ")", inline: true },
      { name: match.teamBName, value: match.teamBBefore + " → **" + match.teamBAfter + "** (" + signed(match.teamBChange) + ")", inline: true }
    )
    .setFooter({ text: "Team ELO • K-factor 32" })
    .setTimestamp(new Date(match.timestamp));
  await channel.send({ embeds: [embed] });
  return { sent: true };
}

const data = new SlashCommandBuilder()
  .setName("elo")
  .setDescription("Manage team ELO, rosters and match results.")
  .addSubcommandGroup(group => group.setName("team").setDescription("Create or delete teams.")
    .addSubcommand(command => command.setName("create").setDescription("Create a team role with 1000 starting ELO.")
      .addStringOption(option => option.setName("name").setDescription("Team and role name").setRequired(true).setMaxLength(40))
      .addStringOption(option => option.setName("color").setDescription("Role colour in hex, for example #5865F2").setMinLength(7).setMaxLength(7).setRequired(false))
      .addAttachmentOption(option => option.setName("icon").setDescription("Optional image for the team role icon").setRequired(false)))
    .addSubcommand(command => command.setName("delete").setDescription("Delete an empty team; retain match history.")
      .addStringOption(option => option.setName("team").setDescription("Choose a team").setRequired(true).setAutocomplete(true))))
  .addSubcommand(command => command.setName("sign").setDescription("Sign a player as a starter or substitute.")
    .addUserOption(option => option.setName("player").setDescription("Player to sign").setRequired(true))
    .addStringOption(option => option.setName("team").setDescription("Choose a team").setRequired(true).setAutocomplete(true))
    .addStringOption(option => option.setName("slot").setDescription("Roster position").setRequired(true)
      .addChoices({ name: "Starter", value: "starter" }, { name: "Substitute", value: "substitute" })))
  .addSubcommand(command => command.setName("unsign").setDescription("Remove a player from a selected team.")
    .addUserOption(option => option.setName("player").setDescription("Player to remove").setRequired(true))
    .addStringOption(option => option.setName("team").setDescription("Choose the team").setRequired(true).setAutocomplete(true)))
  .addSubcommand(command => command.setName("roster").setDescription("View a team's starters and substitutes.")
    .addStringOption(option => option.setName("team").setDescription("Choose a team").setRequired(true).setAutocomplete(true)))
  .addSubcommand(command => command.setName("profile").setDescription("View a team's ELO profile.")
    .addStringOption(option => option.setName("team").setDescription("Choose a team").setRequired(true).setAutocomplete(true)))
  .addSubcommand(command => command.setName("record").setDescription("Record a 4v4 match and update both teams' ELO.")
    .addStringOption(option => option.setName("team_a").setDescription("Choose the first team").setRequired(true).setAutocomplete(true))
    .addStringOption(option => option.setName("team_b").setDescription("Choose the second team").setRequired(true).setAutocomplete(true))
    .addStringOption(option => option.setName("result").setDescription("Match result").setRequired(true)
      .addChoices({ name: "Team A wins", value: "a" }, { name: "Team B wins", value: "b" }, { name: "Draw", value: "draw" })))
  .addSubcommand(command => command.setName("leaderboard").setDescription("View the team ELO leaderboard."))
  .addSubcommand(command => command.setName("history").setDescription("View recent match history.")
    .addStringOption(option => option.setName("team").setDescription("Filter by team (optional)").setRequired(false).setAutocomplete(true))
    .addIntegerOption(option => option.setName("limit").setDescription("Number of matches (1–15)").setMinValue(1).setMaxValue(15).setRequired(false)))
  .addSubcommand(command => command.setName("config").setDescription("Configure staff role and result channel (Administrator only).")
    .addRoleOption(option => option.setName("staff_role").setDescription("Role allowed to manage teams and matches").setRequired(false))
    .addChannelOption(option => option.setName("results_channel").setDescription("Channel for match result embeds")
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(false))
    .addChannelOption(option => option.setName("activity_channel").setDescription("Channel for team sign and unsign updates")
      .addChannelTypes(ChannelType.GuildText, ChannelType.GuildAnnouncement).setRequired(false)));

async function execute(interaction) {
  if (!interaction.inGuild()) {
    await interaction.reply({ content: "ELO commands can only be used in a server.", ephemeral: true });
    return;
  }
  const group = interaction.options.getSubcommandGroup(false);
  const sub = interaction.options.getSubcommand();
  const guild = await readGuild(interaction.guildId);

  try {
    if (group === "team" && sub === "create") {
      requireStaff(interaction, guild);
      const name = cleanName(interaction.options.getString("name", true));
      if (!name) throw new Error("Enter a valid team name.");
      const colorInput = interaction.options.getString("color") || "#5865F2";
      if (!/^#[0-9A-Fa-f]{6}$/.test(colorInput)) throw new Error("Role colour must be a six-digit hex value such as #5865F2.");
      const color = Number.parseInt(colorInput.slice(1), 16);
      const iconAttachment = interaction.options.getAttachment("icon");
      let iconBuffer = null;
      if (iconAttachment) {
        if (!iconAttachment.contentType?.startsWith("image/")) throw new Error("The team role icon must be an image file.");
        const response = await fetch(iconAttachment.url);
        if (!response.ok) throw new Error("Could not download the uploaded role icon.");
        iconBuffer = Buffer.from(await response.arrayBuffer());
      }
      if (Object.values(guild.teams).some(team => team.name.toLowerCase() === name.toLowerCase())) {
        throw new Error("A team with that name already exists.");
      }
      if (!interaction.guild.members.me?.permissions.has(PermissionFlagsBits.ManageRoles)) {
        throw new Error("The bot needs the Manage Roles permission to create team roles.");
      }
      const roleOptions = { name, color, reason: "Create Optimal Ace ELO team role" };
      if (iconBuffer) roleOptions.icon = iconBuffer;
      let role;
      let iconApplied = Boolean(iconBuffer);
      try {
        role = await interaction.guild.roles.create(roleOptions);
      } catch (error) {
        if (!iconBuffer) throw error;
        delete roleOptions.icon;
        role = await interaction.guild.roles.create(roleOptions);
        iconApplied = false;
      }
      let created;
      try {
        created = await mutateGuild(interaction.guildId, current => {
          if (Object.values(current.teams).some(team => team.name.toLowerCase() === name.toLowerCase())) {
            throw new Error("A team with that name already exists.");
          }
          const id = makeTeamId(current.teams);
          const team = { id, name, roleId: role.id, color, elo: STARTING_ELO, peakElo: STARTING_ELO, roster: [], matchesPlayed: 0, wins: 0, createdAt: new Date().toISOString() };
          current.teams[id] = team;
          return team;
        });
      } catch (error) {
        await role.delete("Clean up role after failed team creation").catch(() => {});
        throw error;
      }
      await interaction.reply({
        content: "Created **" + created.name + "** (ID: " + created.id + ") with **1000 ELO** and role " + role.toString() + "." +
          (iconApplied ? " Role icon applied." : iconBuffer ? " The role was created, but Discord did not accept the icon; check whether this server supports role icons." : ""),
        ephemeral: true
      });
      return;
    }

    if (group === "team" && sub === "delete") {
      requireStaff(interaction, guild);
      const team = findTeamOrThrow(guild, interaction.options.getString("team", true));
      if (team.roster.length) throw new Error("Unsign every player before deleting this team.");
      if (team.roleId) {
        const role = await interaction.guild.roles.fetch(team.roleId).catch(() => null);
        if (role) await role.delete("Delete Optimal Ace team role");
      }
      await mutateGuild(interaction.guildId, current => {
        const latest = findTeamOrThrow(current, team.id);
        if (latest.roster.length) throw new Error("Unsign every player before deleting this team.");
        delete current.teams[latest.id];
      });
      await interaction.reply({ content: "Deleted **" + team.name + "** and its Discord role. Previous match history is retained.", ephemeral: true });
      return;
    }

    if (sub === "sign") {
      requireStaff(interaction, guild);
      const player = interaction.options.getUser("player", true);
      const team = findTeamOrThrow(guild, interaction.options.getString("team", true));
      const slot = interaction.options.getString("slot", true);
      if (player.bot) throw new Error("Bots cannot be signed to a team.");
      const role = await ensureTeamRole(interaction, team);
      const member = await interaction.guild.members.fetch(player.id).catch(() => null);
      if (!member) throw new Error("That player must be a member of this server before they can be signed.");
      await mutateGuild(interaction.guildId, current => {
        const latest = findTeamOrThrow(current, team.id);
        for (const existing of Object.values(current.teams)) {
          if (existing.roster.some(memberEntry => memberEntry.userId === player.id)) {
            throw new Error("That player is already signed to **" + existing.name + "**. Unsign them first.");
          }
        }
        const counts = rosterCounts(latest);
        if (slot === "starter" && counts.starters >= 4) throw new Error("That team already has four starters.");
        if (slot === "substitute" && counts.substitutes >= 2) throw new Error("That team already has two substitutes.");
        latest.roster.push({ userId: player.id, slot, joinedAt: new Date().toISOString() });
      });
      try {
        await member.roles.add(role, "Signed to an Optimal Ace team");
      } catch (error) {
        await mutateGuild(interaction.guildId, current => {
          const latest = findTeamOrThrow(current, team.id);
          latest.roster = latest.roster.filter(memberEntry => memberEntry.userId !== player.id);
        }).catch(console.error);
        throw new Error("The roster update was rolled back because the bot could not add the team role. Check the bot's role position and Manage Roles permission.");
      }
      let activity;
      try {
        activity = await sendTeamActivity(interaction, guild.config.activityChannelId, "signed", team, player, slot);
      } catch (error) {
        console.error("Team sign activity announcement failed:", error);
        activity = { sent: false };
      }
      await interaction.reply({
        content: "Signed " + player.toString() + " to **" + team.name + "** as a **" + slot + "**. Team role added." +
          (activity?.sent ? " Activity posted." : guild.config.activityChannelId ? " Activity message could not be posted." : ""),
        ephemeral: true
      });
      return;
    }

    if (sub === "unsign") {
      requireStaff(interaction, guild);
      const player = interaction.options.getUser("player", true);
      const team = findTeamOrThrow(guild, interaction.options.getString("team", true));
      let removedEntry;
      await mutateGuild(interaction.guildId, current => {
        const latest = findTeamOrThrow(current, team.id);
        const index = latest.roster.findIndex(memberEntry => memberEntry.userId === player.id);
        if (index === -1) throw new Error("That player is not signed to **" + latest.name + "**.");
        removedEntry = latest.roster.splice(index, 1)[0];
      });
      if (team.roleId) {
        const member = await interaction.guild.members.fetch(player.id).catch(() => null);
        const role = await interaction.guild.roles.fetch(team.roleId).catch(() => null);
        if (member && role) {
          try {
            await member.roles.remove(role, "Removed from an Optimal Ace team");
          } catch (error) {
            await mutateGuild(interaction.guildId, current => {
              const latest = findTeamOrThrow(current, team.id);
              if (!latest.roster.some(memberEntry => memberEntry.userId === player.id)) latest.roster.push(removedEntry);
            }).catch(console.error);
            throw new Error("The roster update was rolled back because the bot could not remove the team role. Check the bot's role position and Manage Roles permission.");
          }
        }
      }
      let activity;
      try {
        activity = await sendTeamActivity(interaction, guild.config.activityChannelId, "unsigned", team, player);
      } catch (error) {
        console.error("Team unsign activity announcement failed:", error);
        activity = { sent: false };
      }
      await interaction.reply({
        content: "Removed " + player.toString() + " from **" + team.name + "**. Team role removed; ELO was unchanged." +
          (activity?.sent ? " Activity posted." : guild.config.activityChannelId ? " Activity message could not be posted." : ""),
        ephemeral: true
      });
      return;
    }

    if (sub === "roster") {
      const team = findTeamOrThrow(guild, interaction.options.getString("team", true));
      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(team.name + " — Roster")
        .setDescription(rosterText(team)).setFooter({ text: team.id + " • " + team.elo + " ELO" });
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "profile") {
      const team = findTeamOrThrow(guild, interaction.options.getString("team", true));
      const counts = rosterCounts(team);
      const played = team.matchesPlayed || 0;
      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle(team.name)
        .setDescription("Team ID: " + team.id + "\nCurrent ELO: **" + team.elo + "**\nPeak ELO: **" + team.peakElo + "**")
        .addFields(
          { name: "Record", value: (team.wins || 0) + " wins / " + played + " matches", inline: true },
          { name: "Win rate", value: (played ? (team.wins / played * 100).toFixed(1) : "0.0") + "%", inline: true },
          { name: "Roster", value: counts.starters + "/4 starters • " + counts.substitutes + "/2 substitutes", inline: true }
        ).setTimestamp(new Date(team.createdAt));
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "record") {
      requireStaff(interaction, guild);
      const teamA = findTeamOrThrow(guild, interaction.options.getString("team_a", true));
      const teamB = findTeamOrThrow(guild, interaction.options.getString("team_b", true));
      const result = interaction.options.getString("result", true);
      if (teamA.id === teamB.id) throw new Error("A team cannot play against itself.");
      if (rosterCounts(teamA).starters !== 4 || rosterCounts(teamB).starters !== 4) {
        throw new Error("Both teams need exactly four signed starters before a 4v4 match can be recorded.");
      }
      const saved = await mutateGuild(interaction.guildId, current => {
        const a = findTeamOrThrow(current, teamA.id);
        const b = findTeamOrThrow(current, teamB.id);
        if (rosterCounts(a).starters !== 4 || rosterCounts(b).starters !== 4) {
          throw new Error("Both teams need exactly four starters before this match can be recorded.");
        }
        const beforeA = a.elo;
        const beforeB = b.elo;
        const scoreA = result === "a" ? 1 : result === "b" ? 0 : 0.5;
        const changeA = ratingChange(beforeA, beforeB, scoreA);
        const changeB = -changeA;
        a.elo += changeA;
        b.elo += changeB;
        a.peakElo = Math.max(a.peakElo, a.elo);
        b.peakElo = Math.max(b.peakElo, b.elo);
        a.matchesPlayed += 1;
        b.matchesPlayed += 1;
        if (result === "a") a.wins += 1;
        if (result === "b") b.wins += 1;
        const match = {
          number: current.matches.length + 1, timestamp: new Date().toISOString(),
          teamAId: a.id, teamBId: b.id, teamAName: a.name, teamBName: b.name,
          winnerTeamId: result === "a" ? a.id : result === "b" ? b.id : null,
          draw: result === "draw", teamABefore: beforeA, teamBBefore: beforeB,
          teamAChange: changeA, teamBChange: changeB, teamAAfter: a.elo, teamBAfter: b.elo
        };
        current.matches.push(match);
        return { match, channelId: current.config.resultsChannelId };
      });
      let announcement;
      try {
        announcement = await sendResultAnnouncement(interaction, saved.match, saved.channelId);
      } catch (error) {
        console.error("ELO result announcement failed:", error);
        announcement = { sent: false, reason: "The match was saved, but Discord could not send the announcement." };
      }
      const match = saved.match;
      const outcome = match.draw ? "Draw" : match.winnerTeamId === match.teamAId ? match.teamAName + " won" : match.teamBName + " won";
      await interaction.reply({
        content: "Recorded match #" + match.number + ": **" + outcome + "**.\n" +
          match.teamAName + ": " + match.teamABefore + " → **" + match.teamAAfter + "** (" + signed(match.teamAChange) + ")\n" +
          match.teamBName + ": " + match.teamBBefore + " → **" + match.teamBAfter + "** (" + signed(match.teamBChange) + ")\n" +
          (announcement.sent ? "Result embed posted." : "Announcement not posted: " + announcement.reason),
        ephemeral: true
      });
      return;
    }

    if (sub === "leaderboard") {
      const teams = Object.values(guild.teams).sort((a, b) => b.elo - a.elo || a.name.localeCompare(b.name));
      const embed = new EmbedBuilder().setColor(0xD6A84B).setTitle("Team ELO Leaderboard");
      embed.setDescription(teams.length
        ? teams.slice(0, 20).map((team, index) => "**" + (index + 1) + ". " + team.name + "** — " + team.elo + " ELO\n" +
          (team.wins || 0) + " wins / " + (team.matchesPlayed || 0) + " matches").join("\n\n")
        : "No teams have been created yet.");
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "history") {
      const teamInput = interaction.options.getString("team");
      const limit = interaction.options.getInteger("limit") || 10;
      const selected = teamInput ? findTeamOrThrow(guild, teamInput) : null;
      const matches = guild.matches.filter(match => !selected || match.teamAId === selected.id || match.teamBId === selected.id).slice(-limit).reverse();
      const embed = new EmbedBuilder().setColor(0x5865F2).setTitle("Team Match History");
      embed.setDescription(matches.length ? matches.map(match => {
        const outcome = match.draw ? "Draw" : match.winnerTeamId === match.teamAId ? match.teamAName + " won" : match.teamBName + " won";
        return "**#" + match.number + " • " + match.teamAName + " vs " + match.teamBName + "**\n" +
          outcome + " | " + new Date(match.timestamp).toLocaleDateString() + "\n" +
          match.teamAName + ": " + signed(match.teamAChange) + " • " + match.teamBName + ": " + signed(match.teamBChange);
      }).join("\n\n") : "No matching recorded games.");
      await interaction.reply({ embeds: [embed] });
      return;
    }

    if (sub === "config") {
      if (!interaction.memberPermissions?.has(PermissionFlagsBits.Administrator)) {
        throw new Error("Only a server Administrator can configure ELO.");
      }
      const role = interaction.options.getRole("staff_role");
      const channel = interaction.options.getChannel("results_channel");
      const activityChannel = interaction.options.getChannel("activity_channel");
      if (!role && !channel && !activityChannel) throw new Error("Provide a staff role, a results channel, or an activity channel.");
      await mutateGuild(interaction.guildId, current => {
        if (role) current.config.staffRoleId = role.id;
        if (channel) current.config.resultsChannelId = channel.id;
        if (activityChannel) current.config.activityChannelId = activityChannel.id;
      });
      const lines = [];
      if (role) lines.push("ELO staff role: " + role.toString());
      if (channel) lines.push("Results channel: " + channel.toString());
      if (activityChannel) lines.push("Team activity channel: " + activityChannel.toString());
      await interaction.reply({ content: "Updated ELO configuration.\n" + lines.join("\n"), ephemeral: true });
    }
  } catch (error) {
    const message = error.message || "Unable to complete that ELO action.";
    if (interaction.replied || interaction.deferred) {
      await interaction.followUp({ content: message, ephemeral: true }).catch(console.error);
    } else {
      await interaction.reply({ content: message, ephemeral: true }).catch(console.error);
    }
  }
}

async function autocomplete(interaction) {
  if (!interaction.inGuild()) {
    await interaction.respond([]);
    return;
  }
  const focused = interaction.options.getFocused(true);
  if (!["team", "team_a", "team_b"].includes(focused.name)) {
    await interaction.respond([]);
    return;
  }
  const guild = await readGuild(interaction.guildId);
  const query = String(focused.value || "").toLocaleLowerCase();
  const choices = Object.values(guild.teams)
    .filter(team => team.name.toLocaleLowerCase().includes(query) || team.id.toLocaleLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 25)
    .map(team => ({ name: team.name + " (" + team.elo + " ELO)", value: team.id }));
  await interaction.respond(choices);
}

export default { data, execute, autocomplete };
