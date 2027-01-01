import type { AuthAccount } from "@reviewpilot/shared";

declare global {
  namespace Express {
    interface Request {
      auth?: {
        account: AuthAccount;
        sessionId: string;
        csrfTokenHash: string;
        csrfToken: string;
        accessToken: string;
      };
    }
  }
}

export {};
