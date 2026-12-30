import { Button, Result } from "antd";
import { Link } from "react-router-dom";
import { APP_ROUTES } from "../navigation";

export function NotFoundPage() {
  return (
    <Result
      status="404"
      title="Page not found"
      subTitle="The page you requested does not exist in ReviewPilot."
      extra={
        <Link to={APP_ROUTES.dashboard}>
          <Button type="primary">Back to dashboard</Button>
        </Link>
      }
    />
  );
}
