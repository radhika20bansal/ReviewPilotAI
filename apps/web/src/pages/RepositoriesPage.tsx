import { FolderOpenOutlined } from "@ant-design/icons";
import { PlaceholderPage } from "../components/PlaceholderPage";

export function RepositoriesPage() {
  return (
    <PlaceholderPage
      title="Repositories"
      description="Connected GitHub repositories will appear here."
      emptyDescription="Repository discovery is not available in this view yet."
      icon={<FolderOpenOutlined className="placeholder-icon" />}
    />
  );
}
