import { Route, Routes } from "react-router-dom";
import { RequireAuth } from "./components/RequireAuth";
import { AppLayout } from "./layouts/AppLayout";
import { DashboardPage } from "./pages/DashboardPage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PullRequestsPage } from "./pages/PullRequestsPage";
import { RepositoriesPage } from "./pages/RepositoriesPage";
import { ReviewHistoryPage } from "./pages/ReviewHistoryPage";
import { SettingsPage } from "./pages/SettingsPage";
import { PullRequestDetailsPage } from "./pages/PullRequestDetailsPage";
import { ReviewComparePage } from "./pages/ReviewComparePage";
import { ReviewDetailsPage } from "./pages/ReviewDetailsPage";
import { APP_ROUTES, PULL_REQUEST_ROUTES, REVIEW_ROUTES } from "./navigation";

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route element={<RequireAuth />}>
        <Route element={<AppLayout />}>
          <Route path={APP_ROUTES.dashboard} element={<DashboardPage />} />
          <Route path={APP_ROUTES.repositories} element={<RepositoriesPage />} />
          <Route path={APP_ROUTES.pullRequests} element={<PullRequestsPage />} />
          <Route path={PULL_REQUEST_ROUTES.list} element={<PullRequestsPage />} />
          <Route path={PULL_REQUEST_ROUTES.details} element={<PullRequestDetailsPage />} />
          <Route path={APP_ROUTES.reviewHistory} element={<ReviewHistoryPage />} />
          <Route path={REVIEW_ROUTES.repository} element={<ReviewHistoryPage />} />
          <Route path={REVIEW_ROUTES.history} element={<ReviewHistoryPage />} />
          <Route path={REVIEW_ROUTES.compare} element={<ReviewComparePage />} />
          <Route path={REVIEW_ROUTES.details} element={<ReviewDetailsPage />} />
          <Route path={APP_ROUTES.settings} element={<SettingsPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
