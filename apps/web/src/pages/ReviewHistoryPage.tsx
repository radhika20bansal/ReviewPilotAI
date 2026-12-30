import { HistoryOutlined } from "@ant-design/icons";
import { PlaceholderPage } from "../components/PlaceholderPage";

export function ReviewHistoryPage() {
  return (
    <PlaceholderPage
      title="Review History"
      description="Previous review runs and their outcomes will appear here."
      emptyDescription="Review history is not available in this view yet."
      icon={<HistoryOutlined className="placeholder-icon" />}
    />
  );
}
