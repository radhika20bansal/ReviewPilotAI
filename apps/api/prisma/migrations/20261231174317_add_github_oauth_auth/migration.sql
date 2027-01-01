-- AlterTable
ALTER TABLE "reviews" ADD COLUMN     "requested_by_account_id" INTEGER;

-- CreateTable
CREATE TABLE "accounts" (
    "id" SERIAL NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "github_identities" (
    "id" SERIAL NOT NULL,
    "account_id" INTEGER NOT NULL,
    "github_id" BIGINT NOT NULL,
    "github_user_id" INTEGER,
    "login" TEXT NOT NULL,
    "avatar_url" TEXT,
    "html_url" TEXT,
    "encrypted_access_token" TEXT NOT NULL,
    "token_scope" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "github_identities_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "account_id" INTEGER NOT NULL,
    "token_hash" TEXT NOT NULL,
    "csrf_token_hash" TEXT NOT NULL,
    "encrypted_csrf_token" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "revoked_at" TIMESTAMPTZ(3),
    "last_seen_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "oauth_login_states" (
    "id" TEXT NOT NULL,
    "state_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "consumed_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "oauth_login_states_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "github_identities_account_id_key" ON "github_identities"("account_id");

-- CreateIndex
CREATE UNIQUE INDEX "github_identities_github_id_key" ON "github_identities"("github_id");

-- CreateIndex
CREATE INDEX "github_identities_github_user_id_idx" ON "github_identities"("github_user_id");

-- CreateIndex
CREATE INDEX "github_identities_login_idx" ON "github_identities"("login");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_account_id_idx" ON "sessions"("account_id");

-- CreateIndex
CREATE INDEX "sessions_expires_at_idx" ON "sessions"("expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "oauth_login_states_state_hash_key" ON "oauth_login_states"("state_hash");

-- CreateIndex
CREATE INDEX "oauth_login_states_expires_at_idx" ON "oauth_login_states"("expires_at");

-- CreateIndex
CREATE INDEX "reviews_requested_by_account_id_idx" ON "reviews"("requested_by_account_id");

-- AddForeignKey
ALTER TABLE "github_identities" ADD CONSTRAINT "github_identities_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "github_identities" ADD CONSTRAINT "github_identities_github_user_id_fkey" FOREIGN KEY ("github_user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "reviews" ADD CONSTRAINT "reviews_requested_by_account_id_fkey" FOREIGN KEY ("requested_by_account_id") REFERENCES "accounts"("id") ON DELETE SET NULL ON UPDATE CASCADE;
