# Nation Quest

A real-time flags and capitals guessing game for solo players and parties of 2–8.

## Run locally

```powershell
npm install
npm start
```

Open `http://localhost:3000` in multiple browser windows to test a party.

Without Supabase environment variables the app runs in anonymous development mode. Configure authentication before production.

## Accounts and authentication

1. Create a Supabase project.
2. Run [`supabase/schema.sql`](supabase/schema.sql) in the Supabase SQL editor.
3. Copy `.env.example` to `.env`, then set your project URL and publishable key.
4. In Supabase Authentication, enable Email and Google providers.
5. Add `http://localhost:3000` and your production origin to Supabase's allowed redirect URLs.
6. In Google Auth Platform, create a Web application OAuth client. Add your application origins and the Supabase callback URL shown on the Google provider page, then save the Google client ID and secret in Supabase.

Accounts use persistent Supabase sessions. Every account must claim a case-insensitively unique username containing 3–20 characters. It must begin with a letter and may otherwise contain letters, digits, and underscores.

## Included

- Private parties with six-character codes and shareable links
- Public rooms anyone can join
- Host-selected 1, 5, or 10 minute battles
- Flags and country-capitals game modes in solo and multiplayer
- A complete 195-country capital dataset
- Configurable party size from 2 to 8
- Server-authoritative questions, timer, validation, and scoring
- Live leaderboard and rematches
- Google and email/password authentication
- Persistent accounts with globally unique usernames

## Deployment

The repository is prepared for Vercel Functions, Vercel WebSockets, and Redis-backed multiplayer rooms.

1. Push this directory to a GitHub repository.
2. Import that repository into Vercel. The committed `vercel.json` selects the **Express** framework preset and enables Fluid compute.
3. Add an Upstash Redis database from the Vercel Marketplace. Set `REDIS_URL` to its TLS connection string (`rediss://...`).
4. Add `SUPABASE_URL` and `SUPABASE_PUBLISHABLE_KEY` in Vercel Project Settings → Environment Variables.
5. Deploy. Vercel runs the exported Express/Socket.IO server and serves the frontend assets from `public/`.
6. Add the Vercel production URL to Supabase Authentication → URL Configuration and to the Google OAuth authorized origins.

Production Socket.IO connections use `/socket.io` with WebSocket-only transport. Multiplayer rooms, scores, and question positions are stored in Redis, Socket.IO events are shared through the Redis adapter, and signed-in players can resume a match after reconnecting.

Without `REDIS_URL`, local development uses in-memory rooms. Production deployments should always configure Redis. Rooms expire after two hours of inactivity.
