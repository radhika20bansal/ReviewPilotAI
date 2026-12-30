import { ReloadOutlined } from "@ant-design/icons";
import { Alert, Button } from "antd";
import type { ReactNode } from "react";
import { toApiClientError } from "../services/api-error";

type ErrorStateProps = {
  title: string;
  error: unknown;
  onRetry?: () => void;
  retrying?: boolean;
  extraAction?: ReactNode;
};

export function ErrorState({ title, error, onRetry, retrying = false, extraAction }: ErrorStateProps) {
  const { message, details } = toApiClientError(error);
  const detailMessages = Array.isArray(details)
    ? details.map((detail) => detail.message).filter(Boolean)
    : [];

  return (
    <Alert
      className="error-state"
      type="error"
      showIcon
      title={title}
      description={
        <>
          <p className="error-state-message">{[message, ...detailMessages].join(" ")}</p>
          {onRetry || extraAction ? (
            <div className="state-actions">
              {onRetry ? (
                <Button icon={<ReloadOutlined />} loading={retrying} onClick={onRetry}>
                  Retry
                </Button>
              ) : null}
              {extraAction}
            </div>
          ) : null}
        </>
      }
    />
  );
}
