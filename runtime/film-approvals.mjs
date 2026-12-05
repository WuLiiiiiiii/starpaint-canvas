import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import path from "node:path";

export const filmMcpName = "starpaint_canvas";
const productionOnly = new Set(["canvas_generate_video", "canvas_generate_audio", "canvas_generate_storyboard_media", "canvas_generate_batch_rows"]);
const quotedPreproduction = new Set([
    "canvas_generate_image", "canvas_generate_text", "canvas_generate_storyboard_rows", "canvas_edit_image",
    "canvas_analyze_image", "canvas_decompose_image", "film_run_operation", "project_start_workflow_step",
]);
const reject = { action: "decline", content: null };
const accept = { action: "accept", content: null };
const positive = (value) => Number.isSafeInteger(value) && value > 0;
const automatedFilmTools = new Set([
    "runtime_diagnostics", "skill_catalog", "skill_search", "skill_prepare", "skill_read", "canvas_list_open_canvases",
    "canvas_get_context", "canvas_get_state", "canvas_get_selection", "canvas_get_node", "canvas_find_nodes",
    "canvas_find_available_assets", "canvas_get_storyboard", "canvas_get_resources", "canvas_get_timeline",
    "canvas_get_capabilities", "canvas_inspect_node_render", "canvas_get_generation_tasks", "canvas_validate_ops",
    "canvas_preflight_storyboard_media",
    "project_get_context", "project_list_units", "project_create_from_script", "project_extract_asset_candidates",
    "project_confirm_asset_candidate", "project_create_or_update_shots", "project_link_shot_asset",
    "project_link_asset", "project_upsert_asset_version", "project_register_task_output",
    "canvas_create_node", "canvas_update_node", "canvas_update_node_text", "canvas_move_nodes", "canvas_set_viewport",
    "canvas_create_storyboard_video_nodes",
    "canvas_update_storyboard", "canvas_connect_nodes", "canvas_split_image", "canvas_crop_image", "canvas_apply_timeline_operation",
    "canvas_extract_video_frames", "canvas_extract_video_audio",
    "film_list_operations", "film_list_models", "film_validate_strategy", "film_create_run", "film_update_plan", "film_get_run", "film_authorize_run",
    "film_view_image", "film_listen_audio", "film_probe_media", "film_record_model_outputs", "film_check_shot", "canvas_read_quality_reports", "film_record_step_result",
    "film_self_check", "film_get_tasks", "film_wait_task", "film_render_timeline", "film_verify_delivery",
]);
const automatedCanvasOps = new Set(["add_node", "update_node", "connect_nodes", "set_viewport", "select_nodes"]);

function currentGeneratedImage(filePath, startedAt) {
    if (!process.env.CODEX_HOME || typeof filePath !== "string" || !path.isAbsolute(filePath)) return false;
    try {
        const root = realpathSync(path.join(process.env.CODEX_HOME, "generated_images"));
        const file = realpathSync(filePath);
        const relative = path.relative(root, file);
        if (!relative || relative.startsWith("..") || path.isAbsolute(relative) || path.extname(file).toLowerCase() !== ".png") return false;
        const info = statSync(file);
        return info.isFile() && info.mtimeMs >= startedAt;
    } catch {
        return false;
    }
}

export function createFilmApprovals({ budgetLimit, canvasId, resumeRunId, needsAuthorization = false, automatic = false, allowPaidGeneration = true, startedAt = Date.now(), uncertainFilmTask = () => null, quoteFilmStep = () => undefined }) {
    const pending = new Map();
    const automaticReservations = new Map();
    let reserved = 0;
    let closed = false;
    let blocked = "";

    function canSubmit({ runId, stepId, retryOf }) {
        try {
            const issue = uncertainFilmTask({ runId, stepId });
            return !issue || (issue.kind === "not_sent" && issue.stepId === stepId && retryOf === issue.attemptId);
        } catch {
            return false;
        }
    }

    return {
        request({ method, params }) {
            if (method !== "mcpServer/elicitation/request" || params?.serverName !== filmMcpName ||
                params.mode !== "form" || params._meta?.codex_approval_kind !== "mcp_tool_call" ||
                Object.keys(params.requestedSchema?.properties || {}).length) return;
            const tool = String(params._meta.tool_name || "").replace(new RegExp(`^mcp__${filmMcpName}__`), "");
            const args = params._meta.tool_params;
            if (closed || !/^[a-z][a-z0-9_]*$/.test(tool) || !args || typeof args !== "object" || Array.isArray(args) ||
                [args.canvasId, args.expectedCanvasId].some(id => id && id !== canvasId) ||
                args.policy?.budgetPolicy?.toLowerCase?.() === "unbounded" || productionOnly.has(tool) ||
                (tool === "film_create_run" && (!positive(args.budgetLimit) || args.budgetLimit > budgetLimit))) return reject;
            if (resumeRunId && (["film_create_run", "project_create_from_script"].includes(tool) ||
                (args.runId !== undefined && args.runId !== resumeRunId))) return reject;
            if (resumeRunId && tool === "film_authorize_run" &&
                (!automatic || !needsAuthorization || args.runId !== resumeRunId || Object.keys(args.policy ?? {}).length)) return reject;

            const estimate = tool === "film_submit_step" ? args.estimatedCostMicros : null;
            const requiresQuote = tool === "film_submit_step" || quotedPreproduction.has(tool);
            if (!allowPaidGeneration && (requiresQuote || ["film_update_plan", "film_render_timeline", "canvas_upload_file"].includes(tool))) return reject;
            const submission = tool === "film_submit_step" ? { runId: args.runId, stepId: args.stepId, retryOf: args.retryOf } : null;
            if (automatic) {
                if (submission) {
                    const reserve = quote => {
                        if (closed) return reject;
                        if (!positive(quote)) {
                            blocked = "付费步骤缺少可自动核验的渠道报价，未提交生成。";
                            return reject;
                        }
                        if (estimate !== quote || !args.runId || !args.stepId || !args.idempotencyKey || !canSubmit(submission)) {
                            blocked = "视频估算或原任务状态未通过自动核验，未提交新任务。";
                            return reject;
                        }
                        const key = JSON.stringify([args.runId, args.idempotencyKey]);
                        const request = JSON.stringify(args);
                        if (automaticReservations.has(key)) return automaticReservations.get(key) === request ? accept : reject;
                        if (quote > budgetLimit - reserved) {
                            blocked = "视频报价超过本轮剩余预算，未提交生成。";
                            return reject;
                        }
                        automaticReservations.set(key, request);
                        reserved += quote;
                        blocked = "";
                        return accept;
                    };
                    const quote = quoteFilmStep(args);
                    return quote?.then ? quote.then(reserve, () => reserve()) : reserve(quote);
                }
                if (requiresQuote) {
                    blocked = "付费步骤缺少可自动核验的渠道报价，未提交生成。";
                    return reject;
                }
                if (tool === "canvas_upload_file") return currentGeneratedImage(args.filePath, startedAt) ? accept : reject;
                if (tool === "canvas_apply_ops") return Array.isArray(args.ops) &&
                    args.ops.every(op => automatedCanvasOps.has(op?.type)) ? accept : reject;
                return automatedFilmTools.has(tool) ? accept : reject;
            }
            if (submission && !canSubmit(submission)) return reject;
            if (tool === "film_submit_step" && (!positive(estimate) || estimate > budgetLimit - reserved)) return reject;
            if (requiresQuote && reserved >= budgetLimit) return reject;

            const id = randomUUID();
            const parameters = JSON.stringify(args, (key, value) => /^(?:api_?key|secret_?key|authorization|session_?token|access_?token|password|cookie)$/i.test(key) ? "[已隐藏]" : value, 2);
            const item = { id, tool, parameters: parameters.length > 3000 ? parameters.slice(0, 3000) + "\n…（参数已截断）" : parameters,
                estimate, requiresQuote };
            return new Promise(resolve => pending.set(id, { item, resolve, submission }));
        },
        blocker: () => blocked,
        list: () => [...pending.values()].map(({ item }) => ({ ...item, remainingBudget: budgetLimit - reserved })),
        decide(id, allowed, quoteConfirmed, quotedCost) {
            const entry = pending.get(id);
            if (!entry) return false;
            if (allowed && entry.submission && !canSubmit(entry.submission)) {
                pending.delete(id);
                entry.resolve(reject);
                return false;
            }
            if (allowed && entry.item.requiresQuote) {
                const amount = entry.item.estimate ?? quotedCost;
                if (quoteConfirmed !== true || !positive(amount) || amount > budgetLimit - reserved) return false;
                reserved += amount;
            }
            pending.delete(id);
            entry.resolve(allowed ? { action: "accept", content: null } : reject);
            return true;
        },
        close() {
            closed = true;
            for (const entry of pending.values()) entry.resolve({ action: "cancel", content: null });
            pending.clear();
        },
    };
}
