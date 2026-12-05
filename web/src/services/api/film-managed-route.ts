import type { ProductionTaskRequest } from "./production-runs";

type ManagedRoute = { channelId: string; model: string; apiFormat: string; interfaceType?: string };

export function bindManagedFilmRoute(task: ProductionTaskRequest, route: ManagedRoute): ProductionTaskRequest {
    if (!route.channelId || task.logicalModelId) return task;
    const input = task.input || {};
    const original = input.config;
    if (original !== undefined && (typeof original !== "object" || original === null || Array.isArray(original))) {
        throw new Error("制作任务的渠道配置格式无效");
    }
    const config = (original || {}) as Record<string, unknown>;
    const expected = { channelId: route.channelId, model: route.model, apiFormat: route.apiFormat, interfaceType: route.interfaceType };
    for (const [field, value] of Object.entries(expected)) {
        const supplied = config[field];
        if (supplied === undefined || supplied === "" || supplied === value ||
            (field === "model" && supplied === `${route.channelId}::${route.model}`)) continue;
        throw new Error(`制作任务的渠道参数 ${field} 与已选模型不一致`);
    }
    const bound: Record<string, unknown> = { ...config, ...expected };
    const options = input.capabilityOptions;
    const capabilityOptions = options && typeof options === "object" && !Array.isArray(options) ? { ...(options as Record<string, unknown>) } : undefined;
    // Ordinary canvas requests use string seconds in the Go provider config.
    if (typeof bound.videoSeconds === "number" && Number.isFinite(bound.videoSeconds)) bound.videoSeconds = String(bound.videoSeconds);
    if (capabilityOptions && typeof capabilityOptions.videoSeconds === "number" && Number.isFinite(capabilityOptions.videoSeconds)) {
        capabilityOptions.videoSeconds = String(capabilityOptions.videoSeconds);
    }
    return { ...task, input: { ...input, config: bound, ...(capabilityOptions ? { capabilityOptions } : {}) } };
}
