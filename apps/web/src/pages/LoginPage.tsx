import { GithubOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Typography } from "antd";
import { Navigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { LoadingState } from "../components/LoadingState";
import { githubLoginPath } from "../services/auth.service";
import { APP_ROUTES } from "../navigation";

const ERROR_MESSAGES: Record<string, string> = {
  OAUTH_DENIED: "GitHub login was cancelled or the requested permissions were denied.",
  OAUTH_INVALID_STATE: "GitHub login could not be verified. Start the sign-in process again.",
  OAUTH_FAILED: "GitHub sign-in failed. Try again.",
  OAUTH_NOT_CONFIGURED:
    "GitHub sign-in is not configured. Create a GitHub OAuth App and set GITHUB_CLIENT_ID and GITHUB_CLIENT_SECRET in .env.",
};

export function LoginPage() {
  const { status } = useAuth();
  const [params] = useSearchParams();
  const errorCode = params.get("error");
  const errorMessage = errorCode ? (ERROR_MESSAGES[errorCode] ?? "GitHub sign-in failed. Try again.") : null;

  if (status === "loading") {
    return <LoadingState label="Checking sign-in" />;
  }

  if (status === "authenticated") {
    return <Navigate to={APP_ROUTES.dashboard} replace />;
  }

  return (
    <main className="login-page">
      <Card className="login-card">
        <Typography.Title level={3} className="login-title">
          Sign in to ReviewPilot
        </Typography.Title>
        <Typography.Paragraph type="secondary">
          Use your GitHub account to review repositories and pull requests you can access.
        </Typography.Paragraph>
        {errorMessage ? <Alert type="error" showIcon message={errorMessage} className="login-alert" /> : null}
        <Button
          type="primary"
          size="large"
          icon={<GithubOutlined aria-hidden />}
          href={githubLoginPath}
          className="login-button"
          aria-label="Login with GitHub"
        >
          Login with GitHub
        </Button>
      </Card>
    </main>
  );
}
