import { toolInputSchemas } from "../canvas-agent/dist/schemas.js";

export const excludedFilmTools = new Set([
    "canvas_list_projects", "canvas_export_projects", "canvas_import_project_archive", "film_sync_local_models",
]);

function scopeError(message) {
    return {
        isError: true,
        content: [{ type: "text", text: JSON.stringify({
            code: "film_canvas_scope", message, operationOutcome: "not_dispatched",
        }) }],
    };
}

function otherId(value, required) {
    return value !== undefined && value !== "" && value !== required;
}

export function createScopedFilmCaller({ canvasId, invoke, readNative }) {
    return async (name, input) => {
        if (excludedFilmTools.has(name)) return scopeError("一键成片仅能操作本次选择的画布");
        const listed = await invoke("canvas_list_open_canvases", {});
        if (listed.isError) return listed;
        const tabs = JSON.parse(listed.content[0].text);
        const matches = tabs.filter(tab => tab.canvasId === canvasId);
        if (matches.length !== 1 || !matches[0].clientId) {
            return scopeError("请保持本次制作画布在线，并关闭此画布的重复标签");
        }
        const [{ clientId, domainProjectId }] = matches;
        if (name === "canvas_list_open_canvases") return { ...listed, content: [{ type: "text", text: JSON.stringify(matches) }] };
        if ([input.canvasId, input.expectedCanvasId].some(value => otherId(value, canvasId)) ||
            otherId(input.clientId, clientId) || otherId(input.projectId, domainProjectId) ||
            otherId(input.domainProjectId, domainProjectId)) {
            return scopeError("本次制作已锁定目标画布及其关联项目");
        }
        if (name === "project_create_from_script" && (input.createNewCanvas || domainProjectId)) {
            return scopeError("请使用当前画布和关联项目；只可为尚未关联项目的画布建立项目");
        }
        if (input.runId) {
            const run = await readNative("production-runs", input.runId);
            if (run?.canvasId !== canvasId) return scopeError("该制作任务不属于当前画布");
        }
        for (const id of [...(input.taskIds ?? []), ...(input.taskId ? [input.taskId] : [])]) {
            const task = await readNative("tasks", id);
            if (task?.projectId === canvasId) continue;
            const run = task?.productionRunId ? await readNative("production-runs", task.productionRunId) : null;
            if (run?.canvasId !== canvasId) return scopeError("该生成任务不属于当前画布");
        }
        const task = name === "film_submit_step" ? input.task : null;
        if (task && ((otherId(task.projectId, domainProjectId) && otherId(task.projectId, canvasId)) ||
            otherId(task.input?.metadata?.canvasId, canvasId) || otherId(task.input?.metadata?.productionRunId, input.runId))) {
            return scopeError("生成输入必须归属当前画布及原制作任务");
        }
        const shape = toolInputSchemas[name]?.shape;
        if (!shape) return scopeError("当前画布没有此制作工具");
        const scoped = { ...input };
        if ("canvasId" in shape) scoped.canvasId = canvasId;
        if ("clientId" in shape) scoped.clientId = clientId;
        if ("projectId" in shape && domainProjectId) scoped.projectId = domainProjectId;
        if ("domainProjectId" in shape && domainProjectId) scoped.domainProjectId = domainProjectId;
        return invoke(name, scoped);
    };
}
