import type { HealthResponse } from "@reviewpilot/shared";
import { z } from "zod";
import { apiGetData } from "./api";

const healthSchema = z.object({
  status: z.literal("ok"),
  service: z.string(),
  timestamp: z.string(),
});

export async function getHealth(): Promise<HealthResponse> {
  const data = await apiGetData<unknown>("/api/health");
  return healthSchema.parse(data);
}
