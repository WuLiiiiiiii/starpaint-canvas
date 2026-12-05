export function classifyFilmSubmission(row) {
    if (!row) return null;
    // Both an explicit local JSON decode failure and a TCP dial timeout occur
    // before the provider receives HTTP. Other timeouts remain unknown.
    const localFailure = (row.errorCode === "upstream_timeout" && /^Post "https:\/\/[^"\r\n]+": dial tcp [^\s]+: i\/o timeout$/.test(row.failureMessage)) ||
        (row.errorCode === "request_not_sent" && /^任务输入解析失败：json: cannot unmarshal [^\r\n]+ of type string$/.test(row.failureMessage));
    const notSent = row.attemptState === "failed" && row.taskStatus === "failed" &&
        row.pollStage === "create" && row.statusCode === 0 && localFailure &&
        row.routeCount === 1 && row.createCount === 1 &&
        [row.taskProviderId, row.routeProviderId, row.apiProviderId].every(id => id === "");
    return { taskId: row.taskId, stepId: row.stepId, attemptId: row.attemptId,
        errorCode: row.errorCode, kind: notSent ? "not_sent" : "unknown" };
}

export function readFilmSubmissionIssues(db) {
    const statement = db.prepare(`
        SELECT a.generation_task_id AS taskId, a.id AS attemptId, a.step_id AS stepId,
            a.state AS attemptState, t.status AS taskStatus, t.poll_stage AS pollStage,
            t.provider_request_id AS taskProviderId, r.provider_request_id AS routeProviderId,
            l.provider_request_id AS apiProviderId, l.status_code AS statusCode,
            l.error_code AS errorCode, r.failure_message AS failureMessage,
            (SELECT count(*) FROM route_attempts WHERE task_id = t.id) AS routeCount,
            (SELECT count(*) FROM api_call_logs WHERE task_id = t.id AND request_kind = 'create') AS createCount
        FROM production_attempts a
        JOIN tasks t ON t.id = a.generation_task_id
        JOIN route_attempts r ON r.id = (
            SELECT id FROM route_attempts WHERE task_id = t.id
            ORDER BY route_run DESC, attempt_number DESC, started_at DESC LIMIT 1
        )
        LEFT JOIN api_call_logs l ON l.id = (
            SELECT id FROM api_call_logs WHERE task_id = t.id AND request_kind = 'create'
            ORDER BY created_at DESC, id DESC LIMIT 1
        )
        WHERE a.run_id = ? AND (? IS NULL OR a.step_id = ?)
            AND a.state IN ('failed', 'uncertain')
            AND r.dispatch_state = 'submission_unknown'
            AND NOT EXISTS (
                SELECT 1 FROM production_attempts newer
                WHERE newer.run_id = a.run_id AND newer.step_id = a.step_id
                    AND newer.attempt_number > a.attempt_number
            )
        ORDER BY a.updated_at DESC
    `);
    return ({ runId, stepId = null }) => {
        const issues = statement.all(runId, stepId, stepId).map(classifyFilmSubmission);
        return issues.find(issue => issue.kind === "unknown") ?? issues[0] ?? null;
    };
}
