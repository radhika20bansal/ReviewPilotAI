import { Breadcrumb, Typography } from "antd";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export type BreadcrumbItem = {
  label: string;
  to?: string;
};

type PageHeaderProps = {
  title: string;
  description?: string;
  extra?: ReactNode;
  breadcrumbs?: BreadcrumbItem[];
};

export function PageHeader({ title, description, extra, breadcrumbs }: PageHeaderProps) {
  return (
    <>
      {breadcrumbs ? (
        <Breadcrumb
          className="page-breadcrumbs"
          aria-label="Breadcrumb"
          items={breadcrumbs.map(({ label, to }) => ({
            key: to ?? label,
            title: to ? <Link to={to}>{label}</Link> : label,
          }))}
        />
      ) : null}
      <div className="page-header">
        <div className="page-header-main">
          <Typography.Title level={3} className="page-header-title">
            {title}
          </Typography.Title>
          {description ? (
            <Typography.Paragraph type="secondary" className="page-header-description">
              {description}
            </Typography.Paragraph>
          ) : null}
        </div>
        {extra ? <div className="page-header-extra">{extra}</div> : null}
      </div>
    </>
  );
}
