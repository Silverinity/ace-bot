import "dotenv/config";
import {
  Client,
  Collection,
  Events,
  GatewayIntentBits
} from "discord.js";
import ping from "./commands/ping.js";
import send from "./commands/send.js";
import moderation from "./commands/moderation.js";
import elo from "./commands/elo.js";

if (!process.env.DISCORD_TOKEN) {
  throw new Error("Missing DISCORD_TOKEN in .env.");
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds]
});

client.commands = new Collection();
for (const command of [ping, send, moderation, elo]) {
  client.commands.set(command.data.name, command);
}

client.once(Events.ClientReady, (readyClient) => {
  console.log(`Logged in as ${readyClient.user.tag}`);
});

client.on(Events.InteractionCreate, async (interaction) => {
  if (interaction.isAutocomplete()) {
    const command = client.commands.get(interaction.commandName);
    if (!command?.autocomplete) return interaction.respond([]);
    try {
      await command.autocomplete(interaction);
    } catch (error) {
      console.error(`Autocomplete error (${interaction.commandName}):`, error);
      if (!interaction.responded) await interaction.respond([]).catch(console.error);
    }
    return;
  }

  if (!interaction.isChatInputCommand()) return;

  const command = client.commands.get(interaction.commandName);
  if (!command) return;

  try {
    await command.execute(interaction);
  } catch (error) {
    console.error(`Command error (${interaction.commandName}):`, error);

    const reply = {
      content: "Something went wrong while running that command. Check the bot console for details.",
      ephemeral: true
    };

    if (interaction.replied || interaction.deferred) {
      await interaction.followUp(reply).catch(console.error);
    } else {
      await interaction.reply(reply).catch(console.error);
    }
  }
});

client.login(process.env.DISCORD_TOKEN);
