# ReviewPilot

AI pull request reviewer. React and TypeScript on the frontend, Express and TypeScript on the API, PostgreSQL for review history.

This folder is milestone 1: the monorepo, both apps, a Postgres compose file, and a health check the UI can display.

## Requirements

- Node.js 22
- npm 10
- Docker, when you are ready to start PostgreSQL

Docker is not required for the health check.

## Setup

```bash
npm install
copy .env.example .env
```

Start PostgreSQL when Docker is available:

```bash
docker compose up -d
```

## Run

In one terminal:

```bash
npm run dev:api
```

In another:

```bash
npm run dev:web
```

Open http://localhost:5173. The page calls `GET /api/health` through the Vite proxy and shows whether the API is up.

The API listens on http://localhost:4000.

## Layout

```text
apps/web          React + Vite
apps/api          Express
packages/shared   Shared TypeScript contracts
```

GitHub access, the review agents, and the database schema come after this foundation.
