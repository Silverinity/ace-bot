# Optimal Ace

The official Discord bot for the Optimal Ace community.

## Requirements

- Node.js 20 or newer
- A Discord application and bot created in the Discord Developer Portal

## Setup

1. Clone this repository.
2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy `.env.example` to `.env`.
4. Fill in the values in `.env`:
   - `DISCORD_TOKEN`: the bot token from the Discord Developer Portal
   - `CLIENT_ID`: the application ID
   - `GUILD_ID`: the ID of your test Discord server
5. Register the slash commands:

   ```bash
   npm run deploy-commands
   ```

6. Start the bot:

   ```bash
   npm start
   ```

## Current command

- `/ping` — confirms that Optimal Ace is responding.

## Security

Never commit your `.env` file or share your bot token. If a token is exposed, reset it in the Discord Developer Portal.
