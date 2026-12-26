import dotenv from "dotenv";
import path from "node:path";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../../..",
);

dotenv.config({ path: path.join(repoRoot, ".env") });

const parsedPort = Number(process.env.PORT ?? 4000);

export const env = {
  port: Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 4000,
};
