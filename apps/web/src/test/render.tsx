import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ConfigProvider } from "antd";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { AuthProvider, authQueryKey } from "../auth/AuthProvider";
import App from "../App";
import { setCsrfToken } from "../services/csrf-token";
import { TEST_AUTH_SESSION } from "./auth-session";

export function renderApp(route: string, options?: { authenticated?: boolean }) {
  const authenticated = options?.authenticated !== false;
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, refetchOnWindowFocus: false, gcTime: Infinity } },
  });
  if (authenticated) {
    queryClient.setQueryData(authQueryKey, TEST_AUTH_SESSION);
    setCsrfToken(TEST_AUTH_SESSION.csrfToken);
  } else {
    setCsrfToken(null);
  }
  const router = createMemoryRouter([{ path: "*", element: <App /> }], {
    initialEntries: [route],
  });
  const user = userEvent.setup();
  const view = render(
    <QueryClientProvider client={queryClient}>
      <ConfigProvider theme={{ token: { motion: false } }}>
        <AuthProvider>
          <RouterProvider router={router} />
        </AuthProvider>
      </ConfigProvider>
    </QueryClientProvider>,
  );
  const location = () => `${router.state.location.pathname}${router.state.location.search}`;
  return { ...view, user, queryClient, router, location };
}
