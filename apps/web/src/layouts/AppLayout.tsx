import {
  DashboardOutlined,
  FolderOutlined,
  HistoryOutlined,
  LogoutOutlined,
  MenuOutlined,
  PullRequestOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { Avatar, Button, Dropdown, Grid, Layout, Menu, Typography } from "antd";
import { useMemo, useState, type ReactNode } from "react";
import { Outlet, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../auth/AuthProvider";
import { ApiStatusTag } from "../components/ApiStatusTag";
import {
  APP_ROUTES,
  getActiveRoute,
  getPageTitle,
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
  const { account, logout } = useAuth();
  const screens = Grid.useBreakpoint();
  const isCompact = screens.lg === false;
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const collapsed = isCompact ? !mobileNavOpen : false;

  const selectedKey = useMemo(() => getActiveRoute(location.pathname), [location.pathname]);

  const pageTitle = getPageTitle(location.pathname);

  return (
    <Layout className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to content
      </a>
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
          <div className="app-header-right">
            <ApiStatusTag />
            {account ? (
              <Dropdown
                menu={{
                  items: [
                    {
                      key: "logout",
                      icon: <LogoutOutlined />,
                      label: "Sign out",
                      onClick: () => {
                        void logout().then(() => navigate("/login"));
                      },
                    },
                  ],
                }}
              >
                <button type="button" className="account-menu-button" aria-label={`Signed in as ${account.login}`}>
                  <Avatar src={account.avatarUrl ?? undefined} size={28}>
                    {account.login.slice(0, 1).toUpperCase()}
                  </Avatar>
                  <Typography.Text>{account.login}</Typography.Text>
                </button>
              </Dropdown>
            ) : null}
          </div>
        </Header>
        <Content className="app-content" id="main-content">
          <Outlet />
        </Content>
      </Layout>
    </Layout>
  );
}
