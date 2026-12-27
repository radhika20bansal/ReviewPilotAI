import { PrismaPg } from "@prisma/adapter-pg";
import type { DatabaseHealthResponse } from "@reviewpilot/shared";
import { env } from "../config/env.js";
import { PrismaClient, type Prisma } from "../generated/prisma/client.js";

// ES modules are evaluated once per process, so every importer shares this client and its pool.
export const prisma = new PrismaClient({
  // pg waits forever for a connection by default; fail fast so requests surface a 503 instead of hanging.
  adapter: new PrismaPg({ connectionString: env.databaseUrl, connectionTimeoutMillis: 5_000 }),
});

// Lets persistence functions run either standalone or inside prisma.$transaction().
export type DbClient = PrismaClient | Prisma.TransactionClient;

export const checkDatabaseHealth = async (): Promise<DatabaseHealthResponse> => {
  const startedAt = performance.now();
  await prisma.$queryRaw`SELECT 1`;

  return {
    status: "ok",
    database: "postgresql",
    latencyMs: Math.round(performance.now() - startedAt),
    timestamp: new Date().toISOString(),
  };
};

export const disconnectDatabase = (): Promise<void> => prisma.$disconnect();
