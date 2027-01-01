import { SlashCommandBuilder } from "discord.js";

export default {
  data: new SlashCommandBuilder()
    .setName("ping")
    .setDescription("Check whether Optimal Ace is responding."),

  async execute(interaction) {
    await interaction.reply({
      content: "Optimal Ace is online.",
      ephemeral: true
    });
  }
};
