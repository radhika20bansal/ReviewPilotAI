import { PullRequestOutlined } from "@ant-design/icons";
import { PlaceholderPage } from "../components/PlaceholderPage";

export function PullRequestsPage() {
  return (
    <PlaceholderPage
      title="Pull Requests"
      description="Open pull requests and review status will appear here."
      emptyDescription="Pull request listing is not available in this view yet."
      icon={<PullRequestOutlined className="placeholder-icon" />}
    />
  );
}
