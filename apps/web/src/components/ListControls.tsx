import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { Button, Input } from "antd";
import { useNavigate } from "react-router-dom";
import { useState, type ReactNode } from "react";

type SearchInputProps = {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
};

// Router updates are deferred, so the input keeps its own state to avoid dropping keystrokes.
export function SearchInput({ label, placeholder, value, onChange }: SearchInputProps) {
  const [draft, setDraft] = useState(value);
  const [syncedValue, setSyncedValue] = useState(value);
  const [pending, setPending] = useState<string[]>([]);

  if (value !== syncedValue) {
    setSyncedValue(value);
    const index = pending.lastIndexOf(value);
    if (index < 0) {
      setDraft(value);
    }
    setPending(index < 0 || value === draft ? [] : pending.slice(index + 1));
  }

  const handleChange = (next: string) => {
    setDraft(next);
    setPending((current) => (next === value ? [] : [...current, next]));
    onChange(next);
  };

  return (
    <Input
      className="list-search"
      allowClear
      aria-label={label}
      placeholder={placeholder}
      prefix={<SearchOutlined className="muted-icon" aria-hidden="true" />}
      value={draft}
      onChange={(event) => handleChange(event.target.value)}
    />
  );
}

type RefreshButtonProps = {
  onRefresh: () => void;
  refreshing: boolean;
};

export function RefreshButton({ onRefresh, refreshing }: RefreshButtonProps) {
  return (
    <Button icon={<ReloadOutlined />} loading={refreshing} onClick={onRefresh}>
      Refresh
    </Button>
  );
}

type NavigateButtonProps = {
  to: string;
  children: ReactNode;
  primary?: boolean;
  icon?: ReactNode;
  ariaLabel?: string;
};

export function NavigateButton({ to, children, primary = false, icon, ariaLabel }: NavigateButtonProps) {
  const navigate = useNavigate();
  return (
    <Button
      type={primary ? "primary" : "default"}
      icon={icon}
      aria-label={ariaLabel}
      onClick={() => void navigate(to)}
    >
      {children}
    </Button>
  );
}
