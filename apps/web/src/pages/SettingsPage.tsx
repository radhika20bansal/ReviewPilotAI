import { SettingOutlined } from "@ant-design/icons";
import { Avatar, Card, Typography } from "antd";
import { useAuth } from "../auth/AuthProvider";
import { PageHeader } from "../components/PageHeader";

export function SettingsPage() {
  const { account } = useAuth();

  return (
    <section>
      <PageHeader
        title="Settings"
        description="ReviewPilot account details for the signed-in GitHub user."
      />
      <Card className="placeholder-card">
        {account ? (
          <div className="settings-account">
            <Avatar src={account.avatarUrl ?? undefined} size={48}>
              {account.login.slice(0, 1).toUpperCase()}
            </Avatar>
            <div>
              <Typography.Title level={4}>{account.login}</Typography.Title>
              {account.htmlUrl ? (
                <Typography.Link href={account.htmlUrl} target="_blank" rel="noreferrer">
                  GitHub profile
                </Typography.Link>
              ) : null}
            </div>
          </div>
        ) : (
          <Typography.Text type="secondary">
            <SettingOutlined /> Sign in to view account settings.
          </Typography.Text>
        )}
      </Card>
    </section>
  );
}
