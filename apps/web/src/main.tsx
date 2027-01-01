import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App as AntApp, ConfigProvider } from "antd";
import { BrowserRouter } from "react-router-dom";
import { AuthProvider } from "./auth/AuthProvider";
import App from "./App.tsx";
import "./index.css";

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      refetchOnWindowFocus: false,
    },
  },
});

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ConfigProvider
        theme={{
          token: {
            colorPrimary: "#0969da",
            colorInfo: "#0969da",
            colorSuccess: "#1a7f37",
            colorWarning: "#9a6700",
            colorError: "#cf222e",
            colorBgLayout: "#f6f8fa",
            colorBgContainer: "#ffffff",
            colorBorder: "#d0d7de",
            colorText: "#1f2328",
            colorTextSecondary: "#656d76",
            borderRadius: 6,
            fontFamily:
              '-apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif',
          },
          components: {
            Layout: {
              headerBg: "#ffffff",
              headerHeight: 56,
              headerPadding: "0 20px",
              siderBg: "#ffffff",
              bodyBg: "#f6f8fa",
              lightSiderBg: "#ffffff",
            },
            Menu: {
              itemBorderRadius: 6,
              itemMarginInline: 8,
            },
            Card: {
              headerFontSize: 14,
            },
          },
        }}
      >
        <AntApp>
          <BrowserRouter>
            <AuthProvider>
              <App />
            </AuthProvider>
          </BrowserRouter>
        </AntApp>
      </ConfigProvider>
    </QueryClientProvider>
  </StrictMode>,
);
