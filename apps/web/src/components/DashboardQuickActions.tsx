import { FolderOutlined, HistoryOutlined, PullRequestOutlined } from "@ant-design/icons";
import { Card } from "antd";
import { APP_ROUTES } from "../navigation";
import { NavigateButton } from "./ListControls";

export function DashboardQuickActions() {
  return (
    <Card className="dashboard-section-card" title="Quick Actions">
      <div className="state-actions">
        <NavigateButton to={APP_ROUTES.repositories} icon={<FolderOutlined />} primary>
          Browse Repositories
        </NavigateButton>
        <NavigateButton to={APP_ROUTES.pullRequests} icon={<PullRequestOutlined />}>
          Browse Pull Requests
        </NavigateButton>
        <NavigateButton to={APP_ROUTES.reviewHistory} icon={<HistoryOutlined />}>
          View Review History
        </NavigateButton>
      </div>
    </Card>
  );
}
