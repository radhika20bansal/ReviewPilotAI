import { HealthResponse } from "@reviewpilot/shared";


  export const getHealthStatus = (): HealthResponse => {
    return {
      status: "ok",
      service: "reviewpilot-api",
      timestamp: new Date().toISOString(),
    };
  };
  