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

## Review API

All review endpoints return `{ data }` on success and `{ error: { code, message, details? } }` on failure. Reviews are stored locally. These endpoints do not publish GitHub comments or approve pull requests.

Authentication and authorization are not implemented yet. Anyone who can reach the API can start or read reviews. Treat that as a future requirement before exposing the service.

### `POST /api/reviews/repos/:owner/:repo/pulls/:pullNumber`

Starts a review for the latest pull request head. Fetches the repository, pull request and diffs from GitHub, runs the bug, security, performance and code-quality agents, and persists the result.

- `201` with the stored review, including agent executions and findings
- `400` if the path parameters are invalid
- `404` if GitHub cannot find the repository or pull request
- `409` if a review is already running for the same pull request head
- `422` if the pull request head or base changed while the review was starting, or the diff is too large to review
- `429` if GitHub rate-limits the server token

### `GET /api/reviews/:reviewId`

Returns one stored review by ID, including agent execution status and metadata (`model`, token counts, timestamps, duration, error message).

- `200` with the review
- `400` if `reviewId` is invalid
- `404` if the review does not exist

### `GET /api/reviews/:reviewId/findings`

Returns every finding for a review.

- `200` with the findings array
- `400` if `reviewId` is invalid
- `404` if the review does not exist

### `GET /api/reviews/repos/:owner/:repo/pulls/:pullNumber`

Returns review history for a stored pull request, newest first. Supports `page` and `perPage` query parameters.

- `200` with a paginated list of review summaries
- `400` if the path or query parameters are invalid
- `404` if the pull request has not been stored yet
