import { SettingOutlined } from "@ant-design/icons";
import { PlaceholderPage } from "../components/PlaceholderPage";

export function SettingsPage() {
  return (
    <PlaceholderPage
      title="Settings"
      description="Workspace and connection settings will appear here."
      emptyDescription="Settings are not available in this view yet."
      icon={<SettingOutlined className="placeholder-icon" />}
    />
  );
}
