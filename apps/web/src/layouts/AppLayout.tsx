import {
  DashboardOutlined,
  FolderOutlined,
  HistoryOutlined,
  MenuOutlined,
  PullRequestOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { Button, Grid, Layout, Menu, Typography } from "antd";
import { useMemo, useState, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { ApiStatusTag } from "../components/ApiStatusTag";
import {
  APP_ROUTES,
  PAGE_TITLES,
  isAppRoutePath,
  type AppRoutePath,
} from "../navigation";

const { Header, Sider, Content } = Layout;

const NAV_ITEMS: { key: AppRoutePath; icon: ReactNode; label: string }[] = [
  { key: APP_ROUTES.dashboard, icon: <DashboardOutlined />, label: "Dashboard" },
  { key: APP_ROUTES.repositories, icon: <FolderOutlined />, label: "Repositories" },
  { key: APP_ROUTES.pullRequests, icon: <PullRequestOutlined />, label: "Pull Requests" },
  { key: APP_ROUTES.reviewHistory, icon: <HistoryOutlined />, label: "Review History" },
  { key: APP_ROUTES.settings, icon: <SettingOutlined />, label: "Settings" },
];

export function AppLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const screens = Grid.useBreakpoint();
  const isCompact = screens.lg === false;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const collapsed = isCompact ? !mobileNavOpen : false;

  const selectedKey = isAppRoutePath(location.pathname)
    ? location.pathname
    : undefined;

  const pageTitle = useMemo(() => {
    if (isAppRoutePath(location.pathname)) {
      return PAGE_TITLES[location.pathname];
    }

    return "Page not found";
  }, [location.pathname]);

  return (
    <Layout className="app-shell">
      <Sider
        className="app-sider"
        width={240}
        collapsedWidth={0}
        collapsed={isCompact ? collapsed : false}
        trigger={null}
        theme="light"
      >
        <div className="app-brand">
          <span className="app-brand-mark" aria-hidden="true">
            RP
          </span>
          <div>
            <Typography.Text strong className="app-brand-name">
              ReviewPilot
            </Typography.Text>
            <Typography.Text type="secondary" className="app-brand-subtitle">
              Code review
            </Typography.Text>
          </div>
        </div>
        <Menu
          mode="inline"
          selectedKeys={selectedKey ? [selectedKey] : []}
          items={NAV_ITEMS}
          onClick={({ key }) => {
            navigate(key);
            if (isCompact) {
              setMobileNavOpen(false);
            }
          }}
        />
      </Sider>

      {isCompact && mobileNavOpen ? (
        <button
          type="button"
          className="app-sider-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        />
      ) : null}

      <Layout>
        <Header className="app-header">
          <div className="app-header-left">
            {isCompact ? (
              <Button
                type="text"
                icon={<MenuOutlined />}
                aria-label="Open navigation"
                onClick={() => setMobileNavOpen((current) => !current)}
              />
            ) : null}
            <Typography.Text strong>
              {isCompact ? "ReviewPilot" : pageTitle}
            </Typography.Text>
          </div>
          <ApiStatusTag />
        </Header>
        <Content className="app-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
