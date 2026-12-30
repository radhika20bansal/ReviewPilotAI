import { Route, Routes } from "react-router-dom";
import { AppLayout } from "./layouts/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PullRequestsPage } from "./pages/PullRequestsPage";
import { RepositoriesPage } from "./pages/RepositoriesPage";
import { ReviewHistoryPage } from "./pages/ReviewHistoryPage";
import { SettingsPage } from "./pages/SettingsPage";
import { PullRequestDetailsPage } from "./pages/PullRequestDetailsPage";
import { APP_ROUTES, PULL_REQUEST_ROUTES } from "./navigation";

export default function App() {
  return (
    <Routes>
      <Route element={<AppLayout />}>
        <Route path={APP_ROUTES.dashboard} element={<DashboardPage />} />
        <Route path={APP_ROUTES.repositories} element={<RepositoriesPage />} />
        <Route path={APP_ROUTES.pullRequests} element={<PullRequestsPage />} />
        <Route path={PULL_REQUEST_ROUTES.list} element={<PullRequestsPage />} />
        <Route path={PULL_REQUEST_ROUTES.details} element={<PullRequestDetailsPage />} />
        <Route path={APP_ROUTES.reviewHistory} element={<ReviewHistoryPage />} />
        <Route path={APP_ROUTES.settings} element={<SettingsPage />} />
        <Route path="*" element={<NotFoundPage />} />
      </Route>
    </Routes>
  );
}
