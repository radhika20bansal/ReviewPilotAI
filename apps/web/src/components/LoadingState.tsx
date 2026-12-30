import { Card, Skeleton } from "antd";

type LoadingStateProps = {
  label: string;
  rows?: number;
};

export function LoadingState({ label, rows = 4 }: LoadingStateProps) {
  return (
    <div role="status" aria-label={label} aria-busy="true">
      <Card className="list-card">
        {Array.from({ length: rows }, (_, index) => (
          <div className="list-row" key={index}>
            <Skeleton active title={{ width: "40%" }} paragraph={{ rows: 1, width: "70%" }} />
          </div>
        ))}
      </Card>
    </div>
  );
}
