// Shared request and processing caps. GitHub itself never returns more than 3000 files for a pull request.
export const MAX_PAGE = 10_000;
export const MAX_PER_PAGE = 100;
export const MAX_REVIEW_ID = 2_147_483_647;
export const MAX_PULL_NUMBER = 2_147_483_647;
export const GITHUB_PULL_REQUEST_FILE_LIMIT = 3_000;
export const MAX_PATCH_CHARS_PER_FILE = 400_000;
export const MAX_TOTAL_PATCH_CHARS = 4_000_000;
export const MAX_PR_TITLE_CHARS = 512;
export const MAX_PR_BODY_CHARS = 65_536;
export const MAX_AGENT_FINDINGS = 100;
export const MAX_REVIEW_FINDINGS = MAX_AGENT_FINDINGS * 4;
export const MAX_AGENT_ERROR_MESSAGE_CHARS = 500;
export const JSON_BODY_LIMIT = "32kb";
export const GITHUB_REQUEST_TIMEOUT_MS = 15_000;
