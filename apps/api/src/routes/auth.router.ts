import { Router } from "express";
import {
  getCurrentAccount,
  handleGithubCallback,
  logout,
  startGithubLogin,
} from "../controllers/auth.controller.js";
import { requireAuthAndCsrf } from "../middleware/auth.js";

export const authRouter = Router();

authRouter.get("/github", startGithubLogin);
authRouter.get("/github/callback", handleGithubCallback);
authRouter.get("/me", getCurrentAccount);
authRouter.post("/logout", ...requireAuthAndCsrf, logout);
