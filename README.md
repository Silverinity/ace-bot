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

### Team ELO

- `/elo team create` — create a team at 1000 ELO and create its matching Discord role, with optional role colour and icon.
- `/elo team delete` — delete an empty team and its Discord role; old match history remains.
- `/elo sign` — sign a player as a starter or substitute and automatically add the team role.
- `/elo unsign` — remove a player from their team and automatically remove the team role.
- `/elo roster` — view four starter slots and two substitute slots.
- `/elo profile` — view team ELO, peak, record and roster counts.
- `/elo record` — record a head-to-head 4v4 result (Team A win, Team B win or draw).
- `/elo leaderboard` — view teams ordered by numerical ELO.
- `/elo history` — view recent match results and rating changes.
- `/elo config` — configure the ELO staff role, match result channel and team signing activity channel (Administrator only).

ELO management actions require the configured ELO staff role or Administrator permission. Before a staff role is configured, only Administrators can manage teams, sign players or record matches. Public viewing commands are available to everyone.

The bot needs the **Manage Roles** permission, and its highest role must remain above the team roles. Discord may reject a role icon if the server does not support role icons; in that case, the team role is still created with its selected colour.

Each team has a maximum of four starters and two substitutes. A player can only be signed to one team in a server. A recorded match requires exactly four starters on each team. Team ELO is independent of its roster and is not reset when players are signed or removed.

Ratings start at 1000 and use standard two-team Elo with K = 32 and a 400-point scale. A win, loss or draw updates both teams by equal and opposite amounts. Match results are saved in `data/elo.json`; this file is local to the bot host and is intentionally excluded from Git.

Moderation commands check the matching Discord permission at runtime. The bot also needs the relevant permission and a sufficiently high role position. Saved warnings are stored in `data/warnings.json` on the machine running the bot.

## Security

Never commit your `.env` file or share your bot token. If a token is exposed, reset it in the Discord Developer Portal.
