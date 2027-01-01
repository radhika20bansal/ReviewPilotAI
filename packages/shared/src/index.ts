export type HealthResponse = {
  status: "ok";
  service: string;
  timestamp: string;
};

export type DatabaseHealthResponse = {
  status: "ok";
  database: "postgresql";
  latencyMs: number;
  timestamp: string;
};

export type ApiResponse<T> = {
  data: T;
};

export type Pagination = {
  page: number;
  perPage: number;
  hasNextPage: boolean;
};

export type PaginatedResponse<T> = {
  data: T[];
  pagination: Pagination;
};

export type ApiErrorCode =
  | "VALIDATION_ERROR"
  | "GITHUB_UNAUTHORIZED"
  | "GITHUB_FORBIDDEN"
  | "GITHUB_NOT_FOUND"
  | "GITHUB_RATE_LIMITED"
  | "GITHUB_UNPROCESSABLE"
  | "GITHUB_UNAVAILABLE"
  | "DATABASE_UNAVAILABLE"
  | "DATABASE_CONFLICT"
  | "DATABASE_NOT_FOUND"
  | "INTERNAL_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "CSRF_INVALID"
  | "OAUTH_DENIED"
  | "OAUTH_INVALID_STATE"
  | "OAUTH_FAILED"
  | "OAUTH_NOT_CONFIGURED";

export type AuthAccount = {
  id: number;
  login: string;
  avatarUrl: string | null;
  htmlUrl: string | null;
  authenticated: true;
};

export type AuthSession = {
  account: AuthAccount;
  csrfToken: string;
};

export type ApiErrorResponse = {
  error: {
    code: ApiErrorCode;
    message: string;
    details?: { path: string; message: string }[];
  };
};

export type GitHubUser = {
  id: number;
  login: string;
  // "User", "Organization" or "Bot".
  type: string;
  avatarUrl: string;
  htmlUrl: string;
};

export type GitHubRepository = {
  id: number;
  name: string;
  fullName: string;
  owner: string;
  ownerAccount: GitHubUser;
  isPrivate: boolean;
  description: string | null;
  defaultBranch: string;
  language: string | null;
  htmlUrl: string;
  updatedAt: string | null;
};

export type GitHubPullRequestSummary = {
  id: number;
  number: number;
  title: string;
  state: "open" | "closed";
  draft: boolean;
  author: GitHubUser | null;
  headRef: string;
  baseRef: string;
  htmlUrl: string;
  createdAt: string;
  updatedAt: string;
};

export type GitHubPullRequestDetails = GitHubPullRequestSummary & {
  body: string | null;
  merged: boolean;
  mergeable: boolean | null;
  headSha: string;
  baseSha: string;
  labels: string[];
  commits: number;
  additions: number;
  deletions: number;
  changedFiles: number;
};

export type StoredRepository = {
  id: number;
  githubId: number;
  fullName: string;
  owner: string;
  isPrivate: boolean;
  syncedAt: string;
};

export type StoredPullRequestState = "OPEN" | "CLOSED" | "MERGED";

export type StoredPullRequest = {
  id: number;
  githubId: number;
  repositoryFullName: string;
  number: number;
  title: string;
  state: StoredPullRequestState;
  author: string | null;
  syncedAt: string;
};

export type GitHubFileStatus =
  | "added"
  | "removed"
  | "modified"
  | "renamed"
  | "copied"
  | "changed"
  | "unchanged";

export type GitHubPullRequestFile = {
  sha: string | null;
  filename: string;
  previousFilename: string | null;
  status: GitHubFileStatus;
  additions: number;
  deletions: number;
  changes: number;
  // GitHub omits the patch for binary files and very large diffs.
  patch: string | null;
  blobUrl: string;
};

export type AgentName = "bug" | "security" | "performance" | "code-quality";

// Mirrors the Prisma FindingSeverity enum.
export type FindingSeverity = "INFO" | "LOW" | "MEDIUM" | "HIGH" | "CRITICAL";

export type AgentInput = {
  repository: Pick<GitHubRepository, "fullName" | "owner" | "name" | "defaultBranch" | "language">;
  pullRequest: Pick<
    GitHubPullRequestDetails,
    "number" | "title" | "body" | "baseRef" | "headRef" | "baseSha" | "headSha"
  >;
  files: Pick<
    GitHubPullRequestFile,
    "filename" | "previousFilename" | "status" | "additions" | "deletions" | "patch"
  >[];
};

// Line numbers refer to the new (head) version of the file.
export type AgentFinding = {
  severity: FindingSeverity;
  category: string;
  title: string;
  description: string;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  suggestion: string | null;
};

export type AgentExecutionMetadata = {
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  startedAt: string;
  completedAt: string;
  durationMs: number;
};

export type AgentResult = {
  agentName: AgentName;
  findings: AgentFinding[];
  metadata: AgentExecutionMetadata;
};

// Mirrors the Prisma ExecutionStatus enum.
export type ExecutionStatus = "PENDING" | "RUNNING" | "COMPLETED" | "FAILED";

export type ReviewFindingSummary = {
  totalFindings: number;
  bySeverity: Record<FindingSeverity, number>;
  byAgent: Record<AgentName, number>;
  failedAgents: AgentName[];
};

// One specialised agent's outcome, ready to persist as an AgentExecution plus findings.
export type ReviewAgentExecution = {
  agentName: AgentName;
  status: Extract<ExecutionStatus, "COMPLETED" | "FAILED">;
  findings: AgentFinding[];
  errorMessage: string | null;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  startedAt: string;
  completedAt: string;
  durationMs: number;
};

export type ReviewOrchestrationResult = {
  repository: GitHubRepository;
  pullRequest: GitHubPullRequestDetails;
  status: Extract<ExecutionStatus, "COMPLETED" | "FAILED">;
  summary: string;
  findingSummary: ReviewFindingSummary;
  startedAt: string;
  completedAt: string;
  durationMs: number;
  executions: ReviewAgentExecution[];
};

export type StoredFinding = {
  id: number;
  reviewId: number;
  agentExecutionId: number;
  agentName: AgentName;
  severity: FindingSeverity;
  category: string;
  title: string;
  description: string;
  filePath: string | null;
  startLine: number | null;
  endLine: number | null;
  suggestion: string | null;
  createdAt: string;
};

export type StoredAgentExecution = {
  id: number;
  reviewId: number;
  agentName: AgentName;
  status: ExecutionStatus;
  model: string | null;
  promptTokens: number | null;
  completionTokens: number | null;
  errorMessage: string | null;
  startedAt: string | null;
  completedAt: string | null;
  durationMs: number | null;
  findings: StoredFinding[];
};

export type StoredReviewSummary = {
  id: number;
  pullRequestId: number;
  repositoryFullName: string;
  pullRequestNumber: number;
  headSha: string;
  status: ExecutionStatus;
  summary: string | null;
  findingCount: number;
  completedAgentCount: number;
  failedAgentCount: number;
  startedAt: string | null;
  completedAt: string | null;
  createdAt: string;
};

export type StoredReview = StoredReviewSummary & {
  executions: StoredAgentExecution[];
};

export type DashboardReviewStats = {
  total: number;
  completed: number;
  failed: number;
  pending: number;
  running: number;
};

export type DashboardFindingStats = {
  total: number;
  critical: number;
  high: number;
  medium: number;
  low: number;
  info: number;
};

export type DashboardAgentStats = {
  agentName: AgentName;
  completed: number;
  failed: number;
  running: number;
  pending: number;
};

export type DashboardOverview = {
  reviews: DashboardReviewStats;
  findings: DashboardFindingStats;
  repositories: number;
  pullRequests: number;
  agents: DashboardAgentStats[];
};

export type DashboardRecentReview = {
  id: number;
  status: ExecutionStatus;
  repositoryOwner: string;
  repositoryName: string;
  pullRequestNumber: number;
  pullRequestTitle: string;
  headSha: string;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
  totalFindings: number;
  criticalFindings: number;
  highFindings: number;
  completedAgents: number;
  failedAgents: number;
};
