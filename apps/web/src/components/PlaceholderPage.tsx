import { Card, Empty } from "antd";
import type { ReactNode } from "react";
import { PageHeader } from "./PageHeader";

type PlaceholderPageProps = {
  title: string;
  description: string;
  emptyDescription: string;
  icon?: ReactNode;
};

export function PlaceholderPage({
  title,
  description,
  emptyDescription,
  icon,
}: PlaceholderPageProps) {
  return (
    <section>
      <PageHeader title={title} description={description} />
      <Card className="placeholder-card">
        <Empty
          image={icon ?? Empty.PRESENTED_IMAGE_SIMPLE}
          description={emptyDescription}
        />
      </Card>
    </section>
  );
}
