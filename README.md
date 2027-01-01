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

Open http://localhost:5173. Sign in with GitHub, then the page calls the API through the Vite proxy.

The API listens on http://localhost:4000.

## Layout

```text
apps/web          React + Vite
apps/api          Express
packages/shared   Shared TypeScript contracts
```

## Authentication

ReviewPilot uses GitHub OAuth and server-managed sessions. The browser never receives the GitHub client secret or OAuth access token.

1. Create a GitHub OAuth App.
2. Set the callback URL to `http://localhost:5173/api/auth/github/callback` so login cookies are issued on the Vite origin.
3. Put `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and a 64-character hex `TOKEN_ENCRYPTION_KEY` in `.env`.
4. Generate the encryption key with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.

### GitHub permissions

- Identity only: `read:user`
- Public repositories: `read:user public_repo`
- Private repositories and the current review workflow: `read:user repo`

The default scope is `read:user repo` because ReviewPilot lists the signed-in user's repositories and reads pull-request diffs, including private repositories. `repo` is broader than read-only access; GitHub does not offer a narrower classic OAuth scope for private pull-request contents. `GITHUB_TOKEN` remains an optional server fallback and is not sent to the frontend.

### Auth endpoints

- `GET /api/auth/github` starts login and sets a short-lived OAuth state cookie.
- `GET /api/auth/github/callback` validates state, exchanges the code, and creates a session.
- `GET /api/auth/me` returns the signed-in account and CSRF token.
- `POST /api/auth/logout` revokes the current session.

Successful responses use `{ data }`. Failures use `{ error: { code, message, details? } }`. Session cookies are `HttpOnly`, `SameSite=Lax`, and `Secure` in production. Mutating API requests must send `X-CSRF-Token`.

The existing `User` table still stores GitHub repository owners and pull-request authors. Signed-in ReviewPilot accounts live in `accounts` and `github_identities`, keyed by GitHub's numeric user ID.

## Review API

All review endpoints return `{ data }` on success and `{ error: { code, message, details? } }` on failure. Reviews are stored locally. These endpoints do not publish GitHub comments or approve pull requests.

Protected endpoints require a GitHub OAuth session. See **Authentication** below.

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
