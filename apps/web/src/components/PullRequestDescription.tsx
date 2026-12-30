import { Skeleton } from "antd";
import { Component, lazy, Suspense, type ReactNode } from "react";

const MarkdownContent = lazy(() => import("./MarkdownContent"));

type FallbackProps = { content: string; children: ReactNode };

// Falls back to plain text if the renderer cannot be loaded or fails on unusual input.
class PlainTextFallback extends Component<FallbackProps, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? (
      <div className="details-body-plain">{this.props.content}</div>
    ) : (
      this.props.children
    );
  }
}

type PullRequestDescriptionProps = {
  body: string;
  baseUrl: string;
};

export function PullRequestDescription({ body, baseUrl }: PullRequestDescriptionProps) {
  return (
    <div className="details-body" role="region" aria-label="Pull request description" tabIndex={0}>
      <PlainTextFallback content={body}>
        <Suspense
          fallback={
            <div role="status" aria-label="Loading description">
              <Skeleton active title={false} paragraph={{ rows: 3 }} />
            </div>
          }
        >
          <MarkdownContent content={body} baseUrl={baseUrl} />
        </Suspense>
      </PlainTextFallback>
    </div>
  );
}
