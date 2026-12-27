-- Run with:
--   docker exec -i reviewpilot-db psql -U reviewpilot -d reviewpilot -v login=radhika20bansal -v repo=prisma/orm < apps/api/prisma/sql/demo-queries.sql

-- 1. Repositories belonging to a user (by GitHub login).
SELECT r.id, r.full_name, r.language, r.is_private, r.github_updated_at
FROM repositories r
JOIN users u ON u.id = r.owner_id
WHERE u.login = :'login'
ORDER BY r.github_updated_at DESC NULLS LAST;

-- 2. Pull requests belonging to a repository. LEFT JOIN keeps PRs whose author was deleted (author_id IS NULL).
SELECT pr.number, pr.title, pr.state, u.login AS author, pr.github_updated_at
FROM pull_requests pr
JOIN repositories r ON r.id = pr.repository_id
LEFT JOIN users u ON u.id = pr.author_id
WHERE r.full_name = :'repo'
ORDER BY pr.number DESC;

-- 3. The 10 most recent reviews with their findings, one row per review.
-- Enums sort in declaration order, so severity DESC lists CRITICAL first.
WITH recent_reviews AS (
  SELECT * FROM reviews ORDER BY created_at DESC LIMIT 10
)
SELECT
  rv.id AS review_id,
  r.full_name,
  pr.number AS pr_number,
  rv.status,
  rv.created_at,
  COUNT(f.id) AS finding_count,
  COALESCE(
    json_agg(
      json_build_object(
        'agent', ae.agent_name,
        'severity', f.severity,
        'title', f.title,
        'file', f.file_path,
        'line', f.start_line
      ) ORDER BY f.severity DESC
    ) FILTER (WHERE f.id IS NOT NULL),
    '[]'
  ) AS findings
FROM recent_reviews rv
JOIN pull_requests pr ON pr.id = rv.pull_request_id
JOIN repositories r ON r.id = pr.repository_id
LEFT JOIN agent_executions ae ON ae.review_id = rv.id
LEFT JOIN findings f ON f.agent_execution_id = ae.id
GROUP BY rv.id, rv.status, rv.created_at, r.full_name, pr.number
ORDER BY rv.created_at DESC;
