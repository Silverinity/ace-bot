# Optimal Ace

The official Discord bot for the Optimal Ace community.

## Requirements

- Node.js 20 or newer
- A Discord application and bot created in the Discord Developer Portal

## Setup

1. Clone this repository.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env` and fill in `DISCORD_TOKEN`, `CLIENT_ID`, and `GUILD_ID`.
4. Register slash commands with `npm run deploy-commands`.
5. Start the bot with `npm start`.

## Commands

- `/ping` — confirms that Optimal Ace is responding.
- `/send message` and `/send embed` — publish messages as the bot (Administrator permission required).
- `/moderation ban` — ban a member, with optional recent-message deletion.
- `/moderation unban` — unban a user by Discord ID.
- `/moderation kick` — remove a member from the server.
- `/moderation timeout` and `/moderation untimeout` — manage member timeouts.
- `/moderation warn` — issue and save a member warning.
- `/moderation warnings` — view a member's saved warnings.
- `/moderation clear` — bulk-delete up to 100 recent messages.
- `/moderation lock` and `/moderation unlock` — change whether @everyone can send messages in a channel.

Moderation commands check the matching Discord permission at runtime. The bot also needs the relevant permission and a sufficiently high role position. Saved warnings are stored in `data/warnings.json` on the machine running the bot.

## Security

Never commit your `.env` file or share your bot token. If a token is exposed, reset it in the Discord Developer Portal.
