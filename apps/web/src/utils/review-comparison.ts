import type { FindingSeverity, StoredFinding, StoredReview } from "../types/review";
import { FINDING_SEVERITIES } from "../types/review";
import { countFindingsBySeverity, type SeverityCounts } from "./findings";
import { isReviewActive } from "./review";

export type FindingIdentity =
  | { kind: "matchable"; key: string }
  | { kind: "insufficient"; reason: string };

export type ComparedFinding = {
  baseline: StoredFinding | null;
  candidate: StoredFinding | null;
};

export type ReviewComparison =
  | {
      kind: "incompatible";
      message: string;
    }
  | {
      kind: "ready";
      sameHeadSha: boolean;
      findingCountDelta: number;
      severityDeltas: Record<FindingSeverity, number>;
      introduced: StoredFinding[];
      removed: StoredFinding[];
      unchanged: ComparedFinding[];
      severityChanged: ComparedFinding[];
      unmatched: ComparedFinding[];
      findingsComparable: boolean;
      findingsMessage: string | null;
    };

const normalize = (value: string): string => value.trim().toLowerCase();

const hasText = (value: string | null | undefined): value is string =>
  typeof value === "string" && value.trim() !== "";

// Title alone is never enough. Agent, category, file path and a start line are required before two
// findings can be treated as the same issue across reviews. Descriptions may change without
// creating a new identity.
export function findingIdentity(finding: StoredFinding): FindingIdentity {
  if (!hasText(finding.agentName) || !hasText(finding.category) || !hasText(finding.title)) {
    return {
      kind: "insufficient",
      reason: "Agent, category or title is missing, so this finding cannot be matched reliably.",
    };
  }
  if (!hasText(finding.filePath) || finding.startLine === null) {
    return {
      kind: "insufficient",
      reason: "File path or line location is missing, so this finding cannot be matched by title alone.",
    };
  }

  return {
    kind: "matchable",
    key: [
      finding.agentName,
      normalize(finding.category),
      normalize(finding.title),
      finding.filePath.trim(),
      String(finding.startLine),
      finding.endLine === null ? "" : String(finding.endLine),
    ].join("\u0000"),
  };
}

const indexFindings = (findings: StoredFinding[]) => {
  const matchable = new Map<string, StoredFinding[]>();
  const unmatched: StoredFinding[] = [];

  for (const finding of findings) {
    const identity = findingIdentity(finding);
    if (identity.kind === "insufficient") {
      unmatched.push(finding);
      continue;
    }
    const group = matchable.get(identity.key) ?? [];
    group.push(finding);
    matchable.set(identity.key, group);
  }

  const unique = new Map<string, StoredFinding>();
  for (const [key, group] of matchable) {
    if (group.length === 1 && group[0]) {
      unique.set(key, group[0]);
    } else {
      unmatched.push(...group);
    }
  }

  return { unique, unmatched };
};

const severityDeltas = (baseline: SeverityCounts, candidate: SeverityCounts) => {
  const deltas = {} as Record<FindingSeverity, number>;
  for (const severity of FINDING_SEVERITIES) {
    deltas[severity] = candidate[severity] - baseline[severity];
  }
  return deltas;
};

const findingsIncomplete = (review: StoredReview): boolean =>
  isReviewActive(review.status) || review.status === "FAILED";

export function compareReviews(
  baseline: StoredReview,
  candidate: StoredReview,
  baselineFindings: StoredFinding[],
  candidateFindings: StoredFinding[],
): ReviewComparison {
  if (
    baseline.repositoryFullName !== candidate.repositoryFullName ||
    baseline.pullRequestNumber !== candidate.pullRequestNumber
  ) {
    return {
      kind: "incompatible",
      message: "Only reviews of the same pull request can be compared.",
    };
  }

  if (baseline.id === candidate.id) {
    return {
      kind: "incompatible",
      message: "Choose two different reviews of this pull request to compare.",
    };
  }

  const baselineIndex = indexFindings(baselineFindings);
  const candidateIndex = indexFindings(candidateFindings);
  const unchanged: ComparedFinding[] = [];
  const severityChanged: ComparedFinding[] = [];
  const removed: StoredFinding[] = [];
  const introduced: StoredFinding[] = [];

  for (const [key, finding] of baselineIndex.unique) {
    const match = candidateIndex.unique.get(key);
    if (match) {
      const pair = { baseline: finding, candidate: match };
      if (finding.severity === match.severity) {
        unchanged.push(pair);
      } else {
        severityChanged.push(pair);
      }
    } else {
      removed.push(finding);
    }
  }

  for (const [key, finding] of candidateIndex.unique) {
    if (!baselineIndex.unique.has(key)) {
      introduced.push(finding);
    }
  }

  const unmatched: ComparedFinding[] = [
    ...baselineIndex.unmatched.map((finding) => ({ baseline: finding, candidate: null })),
    ...candidateIndex.unmatched.map((finding) => ({ baseline: null, candidate: finding })),
  ];

  const baselineCounts = countFindingsBySeverity(baselineFindings);
  const candidateCounts = countFindingsBySeverity(candidateFindings);
  const matchableCount = baselineIndex.unique.size + candidateIndex.unique.size;
  const findingsComparable =
    unmatched.length === 0 || matchableCount > 0 || (baselineFindings.length === 0 && candidateFindings.length === 0);

  let findingsMessage: string | null = null;
  if (findingsIncomplete(baseline) || findingsIncomplete(candidate)) {
    findingsMessage =
      "One of these reviews did not finish cleanly. Finding comparison uses only the results that were stored.";
  } else if (baselineFindings.length + candidateFindings.length > 0 && matchableCount === 0) {
    findingsMessage =
      "These findings cannot be compared reliably. Matching needs agent, category, title, file path and line location, and titles alone are not treated as the same issue.";
  } else if (unmatched.length > 0) {
    findingsMessage =
      "Some findings are missing a file location or share the same identity fields, so they are listed separately instead of being treated as new or unchanged.";
  }

  return {
    kind: "ready",
    sameHeadSha: baseline.headSha === candidate.headSha,
    findingCountDelta: candidateCounts.total - baselineCounts.total,
    severityDeltas: severityDeltas(baselineCounts, candidateCounts),
    introduced,
    removed,
    unchanged,
    severityChanged,
    unmatched,
    findingsComparable,
    findingsMessage,
  };
}

export function formatCountDelta(delta: number): string {
  if (delta === 0) {
    return "No change";
  }
  return delta > 0 ? `+${delta}` : String(delta);
}
