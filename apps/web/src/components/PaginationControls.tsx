import { LeftOutlined, RightOutlined } from "@ant-design/icons";
import { Button, Select, Typography } from "antd";

type PaginationControlsProps = {
  page: number;
  hasNextPage: boolean;
  onPageChange: (page: number) => void;
  totalPages?: number;
  perPage?: number;
  perPageOptions?: readonly number[];
  onPerPageChange?: (perPage: number) => void;
  disabled?: boolean;
};

// The API reports only whether a next page exists, so navigation is previous/next.
export function PaginationControls({
  page,
  hasNextPage,
  onPageChange,
  totalPages,
  perPage,
  perPageOptions,
  onPerPageChange,
  disabled = false,
}: PaginationControlsProps) {
  const changePage = (next: number) => {
    onPageChange(next);
    window.scrollTo({ top: 0 });
  };

  return (
    <nav className="pagination-controls" aria-label="Pagination">
      {perPage !== undefined && perPageOptions && onPerPageChange ? (
        <Select
          className="pagination-size"
          aria-label="Items per page"
          value={perPage}
          disabled={disabled}
          options={perPageOptions.map((size) => ({ value: size, label: `${size} per page` }))}
          onChange={onPerPageChange}
        />
      ) : null}
      <div className="pagination-buttons">
        <Button
          icon={<LeftOutlined />}
          disabled={disabled || page <= 1}
          onClick={() => changePage(page - 1)}
        >
          Previous
        </Button>
        <Typography.Text type="secondary" aria-live="polite">
          {totalPages ? `Page ${page} of ${totalPages}` : `Page ${page}`}
        </Typography.Text>
        <Button
          icon={<RightOutlined />}
          iconPlacement="end"
          disabled={disabled || !hasNextPage}
          onClick={() => changePage(page + 1)}
        >
          Next
        </Button>
      </div>
    </nav>
  );
}
