# Krikbuzz Match Centre

Build the app described in the attached spec (Krikbuzz Live, a mobile-first live cricket match centre). Follow the attached file in full.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/6995102a-4302-4223-8e4c-556800b25d1f).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm install
npm run dev
```

`npm run dev` starts the Vite app and the Node API/WebSocket server together. The app is served at the Vite URL; `/api` and `/ws` are proxied to the local API on port 3001.

The prototype API implements health, signup/login, the `demo` match, stored ball replay over REST and WebSocket, predictions, leaderboard, chat, Ask, and the admin-only simulation endpoint. Match state is persisted to `data/match-state.json` (ignored by Git). Set `KRIKBUZZ_DATA_FILE` to use a different path.

Optional server settings:

| Variable | Purpose |
| --- | --- |
| `API_HOST`, `API_PORT` | API bind address and port |
| `AUTH_SECRET` | JWT signing key; required outside local development |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Create the server-side admin account |

Run the API contract tests with `npm run test:api`; run the client tests with `npm test`.

This is a single-process prototype with file-backed persistence and template commentary/moderation fallbacks. It is not yet configured for multi-instance hosting, Postgres/Redis, an AI provider, or the existing Cloudflare Worker deployment. Production deployment needs a Node host and durable shared storage before the API can be exposed publicly.
