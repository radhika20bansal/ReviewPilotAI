import type { AgentName, FindingSeverity, StoredFinding } from "../types/review";
import { AGENT_NAMES, FINDING_SEVERITIES } from "../types/review";
import { parseOption, safeExternalUrl } from "./github";
import { AGENT_INFO } from "./review";

export const FINDING_SEVERITY_ORDER = [
  "CRITICAL",
  "HIGH",
  "MEDIUM",
  "LOW",
  "INFO",
] as const satisfies readonly FindingSeverity[];

export const SEVERITY_LABELS: Record<FindingSeverity, string> = {
  CRITICAL: "Critical",
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
  INFO: "Info",
};

export const SEVERITY_FILTERS = ["all", ...FINDING_SEVERITIES] as const;
export type SeverityFilter = (typeof SEVERITY_FILTERS)[number];

export const AGENT_FILTERS = ["all", ...AGENT_NAMES] as const;
export type AgentFilter = (typeof AGENT_FILTERS)[number];

export type FindingFilters = {
  search: string;
  severity: SeverityFilter;
  category: string;
  agent: AgentFilter;
};

export type SeverityCounts = Record<FindingSeverity, number> & { total: number };

const SEVERITY_RANK: Record<FindingSeverity, number> = {
  CRITICAL: 0,
  HIGH: 1,
  MEDIUM: 2,
  LOW: 3,
  INFO: 4,
};

export const emptySeverityCounts = (): SeverityCounts => ({
  CRITICAL: 0,
  HIGH: 0,
  MEDIUM: 0,
  LOW: 0,
  INFO: 0,
  total: 0,
});

export function countFindingsBySeverity(findings: StoredFinding[]): SeverityCounts {
  const counts = emptySeverityCounts();
  for (const finding of findings) {
    counts[finding.severity] += 1;
    counts.total += 1;
  }
  return counts;
}

export const sortFindings = (findings: StoredFinding[]): StoredFinding[] =>
  [...findings].sort((left, right) => {
    const severity = SEVERITY_RANK[left.severity] - SEVERITY_RANK[right.severity];
    return severity !== 0 ? severity : left.id - right.id;
  });

export const uniqueCategories = (findings: StoredFinding[]): string[] =>
  [...new Set(findings.map((finding) => finding.category))].sort((left, right) =>
    left.localeCompare(right),
  );

export const parseSeverityFilter = (value: string | null): SeverityFilter =>
  parseOption(value, SEVERITY_FILTERS, "all");

export const parseAgentFilter = (value: string | null): AgentFilter =>
  parseOption(value, AGENT_FILTERS, "all");

export const parseCategoryFilter = (value: string | null): string => value?.trim() || "all";

const normalize = (search: string): string => search.trim().toLowerCase();

const matchesSearch = (finding: StoredFinding, term: string): boolean =>
  term === "" ||
  [finding.title, finding.description, finding.filePath].some((field) =>
    field?.toLowerCase().includes(term),
  );

export function filterFindings(findings: StoredFinding[], filters: FindingFilters): StoredFinding[] {
  const term = normalize(filters.search);
  return sortFindings(findings).filter((finding) => {
    if (filters.severity !== "all" && finding.severity !== filters.severity) {
      return false;
    }
    if (filters.agent !== "all" && finding.agentName !== filters.agent) {
      return false;
    }
    if (filters.category !== "all" && finding.category !== filters.category) {
      return false;
    }
    return matchesSearch(finding, term);
  });
}

export const isFindingFilterActive = (filters: FindingFilters): boolean =>
  filters.search.trim() !== "" ||
  filters.severity !== "all" ||
  filters.category !== "all" ||
  filters.agent !== "all";

export function formatFindingLocation(
  finding: Pick<StoredFinding, "filePath" | "startLine" | "endLine">,
): string | null {
  if (!finding.filePath) {
    return null;
  }
  if (finding.startLine === null) {
    return finding.filePath;
  }
  if (finding.endLine === null || finding.endLine === finding.startLine) {
    return `${finding.filePath}:${finding.startLine}`;
  }
  return `${finding.filePath}:${finding.startLine}-${finding.endLine}`;
}

export function formatLineRange(
  finding: Pick<StoredFinding, "startLine" | "endLine">,
): string | null {
  if (finding.startLine === null) {
    return null;
  }
  if (finding.endLine === null || finding.endLine === finding.startLine) {
    return `Line ${finding.startLine}`;
  }
  return `Lines ${finding.startLine}–${finding.endLine}`;
}

const githubOrigin = (htmlUrl: string | undefined): string | null => {
  if (!htmlUrl) {
    return "https://github.com";
  }
  const safe = safeExternalUrl(htmlUrl);
  if (!safe) {
    return null;
  }
  try {
    const url = new URL(safe);
    return url.protocol === "https:" ? `${url.protocol}//${url.host}` : null;
  } catch {
    return null;
  }
};

const encodeFilePath = (filePath: string): string | null => {
  const segments = filePath.split("/").filter((segment) => segment.length > 0);
  if (segments.length === 0 || segments.some((segment) => segment === "." || segment === "..")) {
    return null;
  }
  return segments.map(encodeURIComponent).join("/");
};

// Uses the review's stored repository and head commit. Line numbers refer to the new file version.
export function findingSourceUrl(
  review: { repositoryFullName: string; headSha: string },
  finding: Pick<StoredFinding, "filePath" | "startLine" | "endLine">,
  pullRequestHtmlUrl?: string | null,
): string | null {
  if (!finding.filePath || !review.headSha || !/^[^/]+\/[^/]+$/.test(review.repositoryFullName)) {
    return null;
  }
  const origin = githubOrigin(pullRequestHtmlUrl ?? undefined);
  const encodedPath = encodeFilePath(finding.filePath);
  if (!origin || !encodedPath) {
    return null;
  }

  const [owner, repo] = review.repositoryFullName.split("/");
  const url = `${origin}/${encodeURIComponent(owner!)}/${encodeURIComponent(repo!)}/blob/${encodeURIComponent(review.headSha)}/${encodedPath}`;
  if (finding.startLine === null) {
    return url;
  }
  const hash =
    finding.endLine !== null && finding.endLine !== finding.startLine
      ? `#L${finding.startLine}-L${finding.endLine}`
      : `#L${finding.startLine}`;
  return `${url}${hash}`;
}

export function categoryLabel(category: string): string {
  return category
    .split(/[-_]/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export const agentLabel = (agentName: AgentName): string => AGENT_INFO[agentName].label;
