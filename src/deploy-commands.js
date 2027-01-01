import "dotenv/config";
import { REST, Routes } from "discord.js";
import ping from "./commands/ping.js";
import send from "./commands/send.js";
import moderation from "./commands/moderation.js";
import elo from "./commands/elo.js";

const { DISCORD_TOKEN, CLIENT_ID, GUILD_ID } = process.env;

if (!DISCORD_TOKEN || !CLIENT_ID || !GUILD_ID) {
  throw new Error("Missing DISCORD_TOKEN, CLIENT_ID, or GUILD_ID in .env.");
}

const commands = [
  ping.data.toJSON(),
  send.data.toJSON(),
  moderation.data.toJSON(),
  elo.data.toJSON()
];
const rest = new REST({ version: "10" }).setToken(DISCORD_TOKEN);

try {
  await rest.put(
    Routes.applicationGuildCommands(CLIENT_ID, GUILD_ID),
    { body: commands }
  );

  console.log(`Successfully registered ${commands.length} guild command(s).`);
} catch (error) {
  console.error("Failed to register slash commands:", error);
  process.exitCode = 1;
}
