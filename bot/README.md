# VibeTokens Join Bot

A tiny Discord worker that stays online, polls VibeTokens for pending orders, joins members with stored tokens, and reports success/failure so failed joins refund automatically.

This cannot run inside the website host because Discord bots need one long-running gateway connection. Use a free worker host below.

## Fastest free setup — Render worker

1. Create a Discord bot at https://discord.com/developers/applications → New Application → Bot → copy the token.
   - Enable **Server Members Intent**.
   - Invite the bot using the URL you already have:
     `https://discord.com/oauth2/authorize?client_id=1513995919530659861&permissions=9&scope=bot+applications.commands`

2. Go to https://render.com → New → Background Worker.
   - Upload/connect the `bot` folder.
   - Build command: `npm install`
   - Start command: `npm start`

3. Add Environment Variables:
   - `DISCORD_TOKEN` = your bot token from step 1
   - `LOVABLE_API_BASE` = `https://vibetokens.lovable.app/api/public/bot`
   - `BOT_API_KEY` = your `BOT_API_KEY` secret value
   - `JOIN_DELAY_SECONDS` = `5` fallback delay if the website setting is unavailable

4. Deploy. Logs should say `Logged in as ...` and the bot will show online.

5. In SellAuth, paste this webhook URL into every product webhook field:
   ```
   https://vibetokens.lovable.app/api/public/webhooks/sellauth
   ```
   Product names containing `Online` issue online credits. Product names containing `Offline` issue offline credits.

## Alternatives
- **Railway** — New Project → deploy the `bot` folder → same env vars.
- **Fly.io** — `fly launch` in this folder → `fly secrets set DISCORD_TOKEN=... BOT_API_KEY=... LOVABLE_API_BASE=...`.

## Local test
```bash
cd bot
cp .env.example .env  # then edit values
node --env-file=.env index.js
```

## What the bot does

- Polls `GET /api/public/bot/orders/pending` every 5s, joins members via Discord API using the assigned tokens, reports back. Failures auto-refund credits.
- Polls `GET /api/public/bot/tokens/scan` every 60s for token health checks.
- Registers harmless calculator slash commands so the app has a normal-looking Discord presence.
