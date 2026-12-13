import assert from "node:assert/strict";
import { test } from "node:test";
import { Readable } from "node:stream";
import { join, resolve } from "node:path";
import { mkdtemp, mkdir, writeFile, unlink, rmdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import * as filmLaunch from "./film-launch.mjs";
import { filmHandler, filmRequest, filmModelReadiness, filmCodexOptions, filmRunFailure } from "./film-launch.mjs";
import { CodexAppServer, codexThreadConfig } from "./codex-app-server.mjs";
import { createFilmApprovals, filmMcpName } from "./film-approvals.mjs";
import { quoteEasyframeFilmStep } from "./film-channel-quotes.mjs";

const projectRoot = resolve(import.meta.dirname, "..");

test("starts from an explicit script, scoped canvas and positive authorized budget", () => {
    const valid = { canvasId: "preview-canvas", script: "画家推开窗。", budgetLimit: 1600, authorized: true };
    assert.equal(filmRequest(valid).canvasId, valid.canvasId);
    for (const invalid of [
        { ...valid, canvasId: undefined }, { ...valid, canvasId: "../another" }, { ...valid, script: [] },
        { ...valid, budgetLimit: 0 }, { ...valid, authorized: false }, { ...valid, quoteDetails: [] },
    ]) assert.throws(() => filmRequest(invalid));
    assert.equal(filmRequest({ ...valid, quoteDetails: "  渠道报价，H3 Base 480p 每秒 60000 微单位  " }).quoteDetails,
        "渠道报价，H3 Base 480p 每秒 60000 微单位");
});

test("can start automatically without a separate script instruction", () => {
    assert.equal(filmRequest({ canvasId: "preview-canvas", authorized: true, budgetLimit: 100 }).script, "");
    assert.equal(filmRequest({ canvasId: "preview-canvas", authorized: true, budgetLimit: 100, script: " " }).script, "");
});

test("the production launch requires versioned models and identifies models that need per-step quote review", () => {
    assert.deepEqual(filmModelReadiness({}), { missing: ["image", "video"], unpriced: [] });
    const supports = { capabilityRevisionKnown: true, pricingKnown: true };
    assert.deepEqual(filmModelReadiness({ models: [{ capability: "video", supports: { ...supports, pricingKnown: false } }] }),
        { missing: ["image"], unpriced: ["video"] });
    assert.deepEqual(filmModelReadiness({ models: [{ capability: "image", supports }, { capability: "video", supports }] }),
        { missing: [], unpriced: [] });
    assert.deepEqual(filmModelReadiness({ models: [{ capability: "video", supports }] }, { builtInImage: true }),
        { missing: [], unpriced: [] });
});

test("the whole production can expose GPT images independently of the image-only completion mode", () => {
    assert.deepEqual(codexThreadConfig({ features: { sample: true } }, true).features,
        { sample: true, image_generation: true });
    assert.equal(codexThreadConfig(undefined, false).features.image_generation, false);
});

test("a routing discovery timeout retries startup once, before launching any model turn", async () => {
    const methods = [];
    const app = { async request(method) {
        methods.push(method);
        if (methods.length === 1) throw new Error("workspace routing discovery timed out");
        return { approvalPolicy: "never", approvalsReviewer: "user" };
    } };
    await assert.rejects(CodexAppServer.prototype.generate.call(app, { requireManualReview: true }), /人工审批/);
    assert.deepEqual(methods, ["thread/start", "thread/start"]);
});

test("production interruption distinguishes a disconnected Codex process from an unknown error", () => {
    assert.match(filmRunFailure(new Error("Codex process disconnected")), /执行器连接中断/);
    assert.match(filmRunFailure(new Error("workspace routing discovery timed out")), /工作区握手超时/);
    assert.doesNotMatch(filmRunFailure(new Error("raw upstream data")), /raw upstream data/);
});

test("a failed native submission preserves a bounded error receipt without credentials", () => {
    const error = filmLaunch.filmMcpFailure({ tool: "film_submit_step", status: "failed", result: { content: [{
        type: "text", text: JSON.stringify({ error: { code: "runtime_internal_error", httpStatus: 500, message: "input field missing; api_key=private-token" } }),
    }] } });
    assert.deepEqual(error, { tool: "film_submit_step", code: "runtime_internal_error", httpStatus: 500, message: "input field missing; api_key=[已隐藏]" });
    assert.equal(filmLaunch.filmMcpFailure({ tool: "film_submit_step", status: "completed" }), undefined);
});

test("formal film tasks inherit backend-managed route identifiers without changing generation options", async () => {
    const { bindManagedFilmRoute } = await import("../web/src/services/api/film-managed-route.ts");
    const selected = { channelId: "CHANNEL_000001", model: "minimax-h3-base", apiFormat: "openai", interfaceType: "easyframe-h3-mini" };
    const task = { type: "canvas_video", prompt: "test", model: "CHANNEL_000001::minimax-h3-base", input: { mode: "video", config: { videoSeconds: "10", vquality: "720p" }, referenceImages: [{ storageKey: "resource:test" }] } };
    const bound = bindManagedFilmRoute(task, selected);
    assert.deepEqual(bound.input.config, { videoSeconds: "10", vquality: "720p", ...selected });
    assert.deepEqual(bound.input.referenceImages, task.input.referenceImages);
    assert.equal(bound.model, task.model);
    const numeric = bindManagedFilmRoute({ ...task, input: { ...task.input, config: { videoSeconds: 10, vquality: "720p" }, capabilityOptions: { videoSeconds: 10 } } }, selected);
    assert.equal(numeric.input.config.videoSeconds, "10");
    assert.equal(numeric.input.capabilityOptions.videoSeconds, "10");
    assert.throws(() => bindManagedFilmRoute({ ...task, input: { config: { channelId: "OTHER_CHANNEL" } } }, selected), /渠道/);
    assert.equal(bindManagedFilmRoute(task, { ...selected, channelId: "" }), task);
});

function toolRequest(tool, args = {}, serverName = filmMcpName) {
    return { method: "mcpServer/elicitation/request", params: {
        mode: "form", serverName, requestedSchema: { type: "object", properties: {} },
        _meta: { codex_approval_kind: "mcp_tool_call", tool_name: tool, tool_params: args },
    } };
}

test("a Codex tool waits for a one-time user decision and unrelated requests stay unsupported", async () => {
    const approvals = createFilmApprovals({ budgetLimit: 100, canvasId: "test-canvas" });
    assert.equal(approvals.request(toolRequest("film_list_models", {}, "other_server")), undefined);
    assert.deepEqual(await approvals.request(toolRequest("canvas_get_state", { canvasId: "another-canvas" })), { action: "decline", content: null });
    let resolved = false;
    const pending = approvals.request(toolRequest("film_list_models")).then(response => { resolved = true; return response; });
    await Promise.resolve();
    assert.equal(resolved, false);
    const [item] = approvals.list();
    assert.equal(item.tool, "film_list_models");
    assert.equal(approvals.decide(item.id, true), true);
    assert.deepEqual(await pending, { action: "accept", content: null });
    assert.equal(approvals.decide(item.id, true), false);
});

test("automatic production approves scoped reads and edits without creating approvals", async () => {
    const check = createFilmApprovals({ canvasId: "test-canvas", budgetLimit: 120, automatic: true });
    const accepted = { action: "accept", content: null };
    const denied = { action: "decline", content: null };
    assert.deepEqual(check.request(toolRequest("skill_read")), accepted);
    assert.deepEqual(check.request(toolRequest("skill_search", { query: "yingce-film-production" })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_update_storyboard", { canvasId: "test-canvas" })), accepted);
    const crop = { nodeId: "keyframe", crop: { x: 0, y: 0, width: 1, height: 0.98 }, expectedRevision: 1, expectedStateHash: "canvas-state" };
    assert.deepEqual(check.request(toolRequest("canvas_crop_image", { ...crop, expectedCanvasId: "test-canvas" })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_crop_image", { ...crop, expectedCanvasId: "other-canvas" })), denied);
    const row = { nodeId: "script", rowIds: ["shot-1"] };
    assert.deepEqual(check.request(toolRequest("canvas_preflight_storyboard_media", { ...row, kind: "video", canvasId: "test-canvas" })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_create_storyboard_video_nodes", { ...row, expectedCanvasId: "test-canvas", expectedRevision: 1, expectedStateHash: "canvas-state" })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_generate_storyboard_media", { ...row, kind: "video", expectedCanvasId: "test-canvas" })), denied);
    const video = { nodeId: "video", expectedCanvasId: "test-canvas", expectedRevision: 2, expectedStateHash: "canvas-state" };
    assert.deepEqual(check.request(toolRequest("canvas_extract_video_frames", { ...video, params: { timesMs: [0, 5000] } })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_extract_video_audio", { ...video, startMs: 0, endMs: 10000 })), accepted);
    assert.deepEqual(check.request(toolRequest("film_listen_audio", { nodeId: "audio-node" })), accepted);
    assert.deepEqual(check.request(toolRequest("canvas_extract_video_audio", { ...video, expectedCanvasId: "other-canvas" })), denied);
    assert.deepEqual(check.request(toolRequest("canvas_get_context", { canvasId: "other-canvas" })), denied);
    assert.deepEqual(check.request(toolRequest("canvas_apply_ops", { ops: [{ type: "delete_node" }] })), denied);
    assert.deepEqual(check.request(toolRequest("film_submit_step", { estimatedCostMicros: 20 })), denied);
    assert.match(check.blocker(), /报价/);
    assert.equal(check.list().length, 0);
});

test("automatic video approval uses verified quotes and reserves each submission once", async () => {
    const review = createFilmApprovals({
        canvasId: "test-canvas", budgetLimit: 1_000_000, automatic: true,
        quoteFilmStep: () => 600_000,
    });
    const approve = (idempotencyKey, estimatedCostMicros = 600_000) => review.request(toolRequest("film_submit_step", {
        runId: "run", stepId: "shot", idempotencyKey, estimatedCostMicros,
    }));
    assert.equal((await approve("too-small", 400_000)).action, "decline");
    assert.equal((await approve("shot-attempt")).action, "accept");
    assert.equal((await approve("shot-attempt")).action, "accept");
    assert.equal((await approve("second-attempt")).action, "decline");
    assert.match(review.blocker(), /预算/);
    assert.deepEqual(review.list(), []);
});

test("an Easyframe video quote binds exact model revision, resolution and duration", () => {
    const quotes = [{ model: "channel::minimax-h3-base", providerModel: "minimax-h3-base", revision: "base:1",
        prices: { "480p": 60_000, "720p": 70_000 } }];
    const task = { type: "canvas_video", model: quotes[0].model, input: {
        mode: "video", config: { videoSeconds: "10", vquality: "480p" }, capabilityOptions: { videoSeconds: 10, vquality: "480" },
    } };
    const step = { task, capabilityRevision: "base:1" };
    assert.equal(quoteEasyframeFilmStep(quotes, step), 600_000);
    assert.equal(quoteEasyframeFilmStep(quotes, { ...step, capabilityRevision: "base:2" }), undefined);
    const conflicting = { ...task, input: { ...task.input, options: { resolution: "720p" } } };
    assert.equal(quoteEasyframeFilmStep(quotes, { ...step, task: conflicting }), undefined);
    const switched = { ...task, logicalModelId: "unverified-route" };
    assert.equal(quoteEasyframeFilmStep(quotes, { ...step, task: switched }), undefined);
});

test("only a quoted native production step can spend within the authorized budget", async () => {
    const approvals = createFilmApprovals({ budgetLimit: 100, canvasId: "test-canvas" });
    assert.deepEqual(await approvals.request(toolRequest("canvas_generate_video")), { action: "decline", content: null });
    assert.deepEqual(await approvals.request(toolRequest("film_authorize_run", { policy: { budgetPolicy: "unbounded" } })), { action: "decline", content: null });
    assert.deepEqual(await approvals.request(toolRequest("film_submit_step", { estimatedCostMicros: 0 })), { action: "decline", content: null });
    const pending = approvals.request(toolRequest("film_submit_step", { estimatedCostMicros: 60 }));
    const [item] = approvals.list();
    assert.equal(item.estimate, 60);
    assert.equal(approvals.decide(item.id, true, false), false);
    assert.equal(approvals.decide(item.id, true, true), true);
    assert.deepEqual(await pending, { action: "accept", content: null });
    assert.deepEqual(await approvals.request(toolRequest("film_submit_step", { estimatedCostMicros: 60 })), { action: "decline", content: null });
    const image = approvals.request(toolRequest("canvas_generate_image", { canvasId: "test-canvas", count: 1 }));
    const [imageApproval] = approvals.list();
    assert.equal(imageApproval.requiresQuote, true);
    assert.equal(approvals.decide(imageApproval.id, true, true, 41), false);
    assert.equal(approvals.decide(imageApproval.id, true, true, 40), true);
    assert.deepEqual(await image, { action: "accept", content: null });
    const unread = approvals.request(toolRequest("film_list_models"));
    approvals.close();
    assert.deepEqual(await unread, { action: "cancel", content: null });
});

test("only the default ChatGPT connection in the preview uses the verified HTTPS transport", async () => {
    const options = (type, model_provider) => filmCodexOptions({
        request: async (method) => method === "account/read" ? { account: { type } } : { config: { model_provider } },
    }, projectRoot);
    const https = await options("chatgpt", null);
    const provider = https.mcpConfig.model_providers[https.modelProvider];
    assert.equal(provider.supports_websockets, false);
    assert.equal(provider.requires_openai_auth, true);
    const server = https.mcpConfig.mcp_servers[filmMcpName];
    assert.equal(server.default_tools_approval_mode, "prompt");
    assert.equal(server.command, process.execPath);
    assert.equal(server.cwd, projectRoot);
    assert.deepEqual(server.args, [join(projectRoot, "canvas-agent", "dist", "index.js"), "mcp"]);
    assert.equal(server.env.FRAMEFIELD_LOCAL_RUNTIME_CONFIG_DIR, join(projectRoot, "canvas-agent-config"));
    assert.equal(server.env.YINGCE_RUNTIME_ROOT, projectRoot);
    for (const [type, configured] of [["apiKey", null], ["chatgpt", "custom"]]) {
        assert.equal((await options(type, configured)).modelProvider, undefined);
    }
});

test("a film thread disables unrelated integrations while retaining the scoped production server", async () => {
    const methods = [];
    const opts = await filmCodexOptions({ request: async method => {
        methods.push(method);
        return { config: { mcp_servers: { external: {}, [filmMcpName]: {} }, plugins: { "other@market": { enabled: true } } } };
    } }, projectRoot, { canvasId: "test-canvas", requireBuiltInImage: true, accountType: "chatgpt" });
    assert.deepEqual(methods, ["config/read"]);
    assert.equal(opts.mcpConfig.mcp_servers.external.enabled, false);
    assert.equal(opts.mcpConfig.plugins["other@market"].enabled, false);
    assert.equal(opts.mcpConfig.features.apps, false);
    assert.equal(opts.mcpConfig.mcp_servers[filmMcpName].default_tools_approval_mode, "prompt");
    assert.equal(opts.mcpConfig.mcp_servers[filmMcpName].args.at(-1), "test-canvas");
});

test("a new launcher can find the native run and rejects duplicate starts", async (t) => {
    const canvasId = "test-canvas";
    const native = { id: "original-run", canvasId, status: "repairing", budgetLimit: 100, spent: 35, reserved: 10 };
    t.mock.method(globalThis, "fetch", async (url) => {
        if (url === "http://127.0.0.1:18552/api/production-runs") return Response.json({ data: { runs: [native] } });
        if (url === "http://127.0.0.1:18552/api/production-runs/original-run") {
            return Response.json({ data: { ...native, policy: { authorizationStatus: native.status === "planning" ? "planning" : "authorized" } } });
        }
        throw new Error(`Unexpected request ${url}`);
    });
    const origin = "http://127.0.0.1:18551";
    const handle = filmHandler({ root: projectRoot, port: 18551, uncertainFilmTask: ({ runId }) =>
        runId === native.id && native.status === "repairing" ? { taskId: "original-task", errorCode: "upstream_timeout" } : null });
    const call = async (method, data) => {
        const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []), {
            method, headers: { host: "127.0.0.1:18551", origin, "content-type": "application/json" },
        });
        let status;
        let response;
        await handle(new URL(`/api/portable/one-click-film?canvasId=${canvasId}`, origin), req, {
            writeHead(code) { status = code; }, end(body) { response = JSON.parse(body); },
        });
        return { status, response };
    };
    const { response } = await call("GET");
    assert.equal(response.data.runId, native.id);
    assert.equal(response.data.remainingBudget, 55);
    assert.equal(response.data.canResume, true);
    assert.match(response.data.message, /超时.*受理状态未知.*original-task/);
    assert.equal((await call("POST", { canvasId, script: "这不是原任务。", authorized: true, budgetLimit: 100 })).status, 409);
    assert.equal((await call("POST", { canvasId, resumeRunId: "different-run", authorized: true })).status, 409);
    native.status = "paused";
    assert.equal((await call("GET")).response.data.canResume, false);
    for (const status of ["waiting_external", "rendering"]) {
        native.status = status;
        assert.equal((await call("GET")).response.data.canResume, true);
    }
    Object.assign(native, { status: "planning", spent: 0, reserved: 0 });
    const planning = (await call("GET")).response.data;
    assert.equal(planning.canResume, true);
    assert.equal(planning.needsAuthorization, true);
    assert.equal(planning.remainingBudget, 100);
    for (const options of [{}, { budgetLimit: 101, automatic: true }, { budgetLimit: 100, automatic: false }]) {
        assert.equal((await call("POST", { canvasId, resumeRunId: native.id, authorized: true, ...options })).status, 409);
    }
});

test("an exported but unverified film has a playable preview from its actual native render task", async t => {
    const canvasId = "test-canvas", runId = "original-run";
    const run = { id: runId, canvasId, status: "waiting_agent", budgetLimit: 100, spent: 30, reserved: 0, policy: { authorizationStatus: "authorized" },
        steps: [{ id: "render-step", stepKey: "timeline:master", status: "succeeded", outputArtifactIds: ["source-video", "rendered-video"] },
            { id: "quality-step", stepKey: "quality:full-film", status: "uncertain" }],
        attempts: [{ stepId: "render-step", state: "succeeded", generationTaskId: "render-task", attemptNumber: 1 }],
        events: [{ type: "step_result_recorded", objectId: "quality-step", payloadJson: JSON.stringify({ evidence: { reviewedMedia: [{ resourceId: "rendered-video", checks: [{ name: "audio_final_mix", status: "uncertain" }], audioReview: { listeningStatus: "not_performed" } }] } }) }] };
    const task = { id: "render-task", type: "timeline_render", status: "succeeded", productionRunId: runId, productionStepId: "render-step", resultJson: JSON.stringify({ resourceId: "rendered-video" }) };
    const resource = { id: "rendered-video", status: "ready", kind: "video", mimeType: "video/mp4", size: 900 };
    t.mock.method(globalThis, "fetch", async url => {
        if (url.endsWith("/production-runs")) return Response.json({ data: { runs: [run] } });
        if (url.endsWith(`/production-runs/${runId}`)) return Response.json({ data: run });
        if (url.endsWith("/tasks/render-task")) return Response.json({ data: task });
        if (url.endsWith("/resources/rendered-video")) return Response.json({ data: { resource } });
        throw new Error(`Unexpected request ${url}`);
    });
    const handle = filmHandler({ root: projectRoot, port: 18551 });
    const read = async () => {
        let data;
        await handle(new URL(`http://127.0.0.1:18551/api/portable/one-click-film?canvasId=${canvasId}`),
            Object.assign(Readable.from([]), { method: "GET", headers: { host: "127.0.0.1:18551" } }),
            { writeHead(status) { assert.equal(status, 200); }, end(body) { data = JSON.parse(body).data; } });
        return data;
    };
    const preview = await read();
    assert.equal(preview.previewResourceId, "rendered-video");
    assert.equal(preview.resourceId, undefined);
    assert.equal(preview.status, "已导出，待验收");
    assert.match(preview.message, /音轨.*听审/);
    task.productionRunId = "other-run";
    assert.equal((await read()).previewResourceId, undefined);
    task.productionRunId = runId;
    resource.status = "failed";
    assert.equal((await read()).previewResourceId, undefined);
});

test("post-render review cannot request another paid video generation", async () => {
    const review = createFilmApprovals({ canvasId: "test-canvas", resumeRunId: "original-run", budgetLimit: 100, automatic: true, allowPaidGeneration: false,
        quoteFilmStep: () => { throw new Error("No quote or paid operation should be needed"); } });
    const request = toolRequest("film_submit_step", { runId: "original-run", stepId: "video-step", estimatedCostMicros: 10, idempotencyKey: "new" });
    assert.deepEqual(await review.request(request), { action: "decline", content: null });
    for (const tool of ["film_update_plan", "film_render_timeline", "canvas_upload_file"]) {
        assert.deepEqual(await review.request(toolRequest(tool, { runId: "original-run" })), { action: "decline", content: null });
    }
    assert.deepEqual(await review.request(toolRequest("film_get_run", { runId: "original-run" })), { action: "accept", content: null });
});

test("other canvases can identify the running job without receiving its approval details", async (t) => {
    const origin = "http://127.0.0.1:18551";
    const canvasId = "film-canvas";
    const title = "测试画布";
    const { promise, reject } = Promise.withResolvers();
    let initializing = false;
    t.mock.method(CodexAppServer.prototype, "initialize", () => {
        initializing = true;
        return promise;
    });
    t.mock.method(globalThis, "fetch", async (url, options) => {
        if (url === "http://127.0.0.1:18552/api/production-runs") return Response.json({ data: { runs: [] } });
        assert.equal(url, "http://127.0.0.1:18571/api/tools");
        const { name } = JSON.parse(options.body);
        if (name === "canvas_list_open_canvases") {
            return Response.json({ ok: true, result: [{ canvasId, clientId: "fixture-client", title }] });
        }
        assert.equal(name, "film_list_models");
        return Response.json({ ok: true, result: { models: [{
            capability: "video", supports: { capabilityRevisionKnown: true, pricingKnown: true },
        }] } });
    });
    const fixture = await mkdtemp(join(projectRoot, ".film-test-"));
    const configDir = join(fixture, "canvas-agent-config");
    const configFile = join(configDir, "canvas-agent.json");
    await mkdir(configDir);
    await writeFile(configFile, JSON.stringify({url: "http://127.0.0.1:18571", portableBackendApiUrl: "http://127.0.0.1:18552/api", token: "fixture-only"}));
    t.after(async () => {
        await unlink(configFile);
        await rmdir(configDir);
        for (let attempt = 0; ; attempt++) {
            try { await rmdir(fixture); break; }
            catch (error) { if (error.code !== "EBUSY" || attempt >= 30) throw error; await delay(100); }
        }
    });
    const handle = filmHandler({ root: fixture, port: 18551 });
    const call = async (query, data) => {
        const req = Object.assign(Readable.from(data ? [Buffer.from(JSON.stringify(data))] : []), {
            method: data ? "POST" : "GET",
            headers: { host: "127.0.0.1:18551", origin, "content-type": "application/json" },
        });
        let result;
        await handle(new URL("/api/portable/one-click-film?" + query, origin), req, {
            writeHead(status) { assert.equal(status, data ? 202 : 200); },
            end(body) { result = JSON.parse(body).data; },
        });
        return result;
    };
    const previousExecutable = process.env.STARPAINT_CODEX_EXE;
    process.env.STARPAINT_CODEX_EXE = process.execPath;
    try {
        const started = await call("", { canvasId, authorized: true, budgetLimit: 100 });
        const legacy = await call("canvasId=other-canvas");
        assert.equal(legacy, null);
        const other = await call("canvasId=other-canvas&withActive=1");
        assert.deepEqual(other, { job: null, activeCanvasId: canvasId, activeCanvasTitle: title });
        const owner = await call("canvasId=film-canvas&withActive=1");
        assert.equal(owner.job.id, started.id);
        assert.equal(owner.job.canvasTitle, title);
        assert.deepEqual(owner.job.approvals, []);
        assert.equal(owner.activeCanvasId, null);
    } finally {
        if (previousExecutable === undefined) delete process.env.STARPAINT_CODEX_EXE;
        else process.env.STARPAINT_CODEX_EXE = previousExecutable;
        // End the fake handshake without calling a Codex model or media provider.
        if (initializing) reject(new Error("fixture finished"));
    }
});

test("an unconfirmed upstream submission blocks replacement and is checked again before approving", async () => {
    const blocked = new Set(["shot-01"]);
    const approvals = createFilmApprovals({
        budgetLimit: 100, canvasId: "test-canvas",
        uncertainFilmTask: ({ stepId }) => blocked.has(stepId) ? { taskId: "original-task" } : null,
    });
    const submit = stepId => toolRequest("film_submit_step", { runId: "original-run", stepId, estimatedCostMicros: 25 });
    assert.deepEqual(approvals.request(submit("shot-01")), { action: "decline", content: null });
    assert.equal(approvals.list().length, 0);
    const pending = approvals.request(submit("shot-02"));
    const [item] = approvals.list();
    blocked.add("shot-02");
    assert.equal(approvals.decide(item.id, true, true), false);
    assert.deepEqual(await pending, { action: "decline", content: null });
    const status = approvals.request(toolRequest("film_wait_task", { taskId: "original-task" }));
    const [read] = approvals.list();
    assert.equal(approvals.decide(read.id, true), true);
    assert.deepEqual(await status, { action: "accept", content: null });
});

test("only a confirmed pre-connection failure can be retried against its original attempt", async () => {
    const { classifyFilmSubmission } = await import("./film-submission-status.mjs");
    const original = {
        taskId: "task-01", stepId: "shot-01", attemptId: "attempt-01", attemptState: "failed",
        taskStatus: "failed", pollStage: "create", statusCode: 0, errorCode: "upstream_timeout",
        taskProviderId: "", routeProviderId: "", apiProviderId: "", routeCount: 1, createCount: 1,
        failureMessage: 'Post "https://open.easyframe.cn/v1/videos": dial tcp 192.0.2.10:443: i/o timeout',
    };
    const retryable = classifyFilmSubmission(original);
    assert.equal(retryable.kind, "not_sent");
    const parseFailure = { ...original, errorCode: "request_not_sent", failureMessage: "任务输入解析失败：json: cannot unmarshal number into Go struct field canvasGenerationInput.config.videoSeconds of type string" };
    assert.equal(classifyFilmSubmission(parseFailure).kind, "not_sent");
    assert.equal(classifyFilmSubmission({ ...parseFailure, apiProviderId: "upstream" }).kind, "unknown");
    assert.equal(classifyFilmSubmission({ ...parseFailure, failureMessage: "unknown upstream error" }).kind, "unknown");
    for (const difference of [
        { failureMessage: 'Post "https://open.easyframe.cn/v1/videos": context deadline exceeded' },
        { failureMessage: 'Post "https://open.easyframe.cn/v1/videos": read tcp 192.0.2.10:443: i/o timeout' },
        { statusCode: 504 }, { apiProviderId: "upstream-1" }, { routeProviderId: "upstream-1" },
        { taskProviderId: "upstream-1" }, { createCount: 2 }, { routeCount: 2 }, { attemptState: "uncertain" },
    ]) {
        assert.equal(classifyFilmSubmission({ ...original, ...difference }).kind, "unknown");
    }
    const approvals = createFilmApprovals({ budgetLimit: 200, canvasId: "canvas-1", uncertainFilmTask: () => retryable });
    const request = retryOf => toolRequest("film_submit_step", { runId: "run-1", stepId: "shot-01", retryOf, estimatedCostMicros: 25 });
    const wrong = approvals.request(request("wrong-attempt"));
    assert.equal(approvals.list().length, 0);
    assert.deepEqual(wrong, { action: "decline", content: null });
    const pending = approvals.request(request(original.attemptId));
    const [item] = approvals.list();
    assert.ok(item);
    assert.equal(approvals.decide(item.id, true, false), false);
    assert.equal(approvals.decide(item.id, true, true), true);
    assert.deepEqual(await pending, { action: "accept", content: null });
});

test("a resumed job can read or continue only its original run", async () => {
    const approvals = createFilmApprovals({ budgetLimit: 0, canvasId: "test-canvas", resumeRunId: "original-run" });
    const decline = { action: "decline", content: null };
    assert.deepEqual(approvals.request(toolRequest("film_create_run", { budgetLimit: 1 })), decline);
    assert.deepEqual(approvals.request(toolRequest("film_get_run", { runId: "another-run" })), decline);
    assert.deepEqual(approvals.request(toolRequest("film_authorize_run", { runId: "original-run" })), decline);
    assert.deepEqual(approvals.request(toolRequest("film_submit_step", { runId: "original-run", estimatedCostMicros: 1 })), decline);
    const read = approvals.request(toolRequest("film_get_run", { runId: "original-run" }));
    assert.equal(approvals.decide(approvals.list()[0].id, true), true);
    assert.deepEqual(await read, { action: "accept", content: null });
});

test("an explicitly authorized planning continuation can repair and authorize only its original plan", () => {
    const canvasId = "test-canvas", runId = "original-run", budgetLimit = 700_000;
    const input = filmRequest({ canvasId, resumeRunId: runId, budgetLimit, automatic: true, authorized: true });
    assert.equal(input.budgetLimit, budgetLimit);
    const check = createFilmApprovals({ ...input, needsAuthorization: true });
    const accepted = { action: "accept", content: null }, denied = { action: "decline", content: null };
    assert.deepEqual(check.request(toolRequest("film_update_plan", { runId, expectedRevision: 1 })), accepted);
    assert.deepEqual(check.request(toolRequest("film_authorize_run", { runId, expectedRevision: 2 })), accepted);
    assert.deepEqual(check.request(toolRequest("film_authorize_run", { runId: "other-run", expectedRevision: 2 })), denied);
    assert.deepEqual(check.request(toolRequest("film_authorize_run", { runId, expectedRevision: 2, policy: { budgetLimit: 9_000_000 } })), denied);
    assert.deepEqual(check.request(toolRequest("film_create_run", { canvasId, budgetLimit })), denied);
});

test("one-click MCP binds every tool to the selected canvas when another canvas is open", async () => {
    const { createScopedFilmCaller } = await import("./film-canvas-scope.mjs");
    const selected = { canvasId: "current-canvas", clientId: "current-page", domainProjectId: "current-project" };
    const other = { canvasId: "other-canvas", clientId: "other-page", domainProjectId: "other-project" };
    let tabs = [other, selected];
    const dispatched = [];
    const result = value => ({ content: [{ type: "text", text: JSON.stringify(value) }] });
    const call = createScopedFilmCaller({
        canvasId: selected.canvasId,
        invoke: async (name, args) => name === "canvas_list_open_canvases" ? result(tabs)
            : (dispatched.push({ name, args }), result(args)),
        readNative: async () => ({ canvasId: other.canvasId }),
    });
    const open = await call("canvas_list_open_canvases", {});
    assert.deepEqual(JSON.parse(open.content[0].text), [selected]);
    await call("canvas_get_context", { detail: "summary" });
    assert.deepEqual(dispatched[0].args, { detail: "summary", canvasId: selected.canvasId, clientId: selected.clientId });
    for (const [name, args] of [
        ["canvas_get_context", { canvasId: other.canvasId }],
        ["canvas_get_context", { clientId: other.clientId }],
        ["project_get_context", { projectId: other.domainProjectId }],
        ["film_record_step_result", { runId: "other-run" }],
        ["project_create_from_script", { createNewCanvas: true }],
    ]) {
        assert.equal((await call(name,args)).isError,true);
    }
    tabs = [other, selected, { ...selected, clientId: "same-canvas-second-tab" }];
    assert.equal((await call("canvas_get_context", {})).isError,true);
    assert.equal(dispatched.length,1);
});

test("film image review returns actual bytes only for ready images on the scoped canvas", async () => {
    const { viewFilmImage } = await import("./film-image-review.mjs");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAA", "base64");
    let fetched = 0;
    const call = async (_name, input) => ({ content: [{ type: "text", text: JSON.stringify({
        resources: input.nodeIds[0] === "image-node" ? [
            { nodeId: "image-node", nodeType: "image", resourceId: "image-resource", isReady: true },
        ] : [],
    }) }] });
    const fetchImage = async (url, options) => {
        fetched++;
        assert.equal(url, "http://127.0.0.1:18552/api/resources/image-resource/file?direct=1");
        assert.equal(options.redirect, "error");
        return new Response(png, { headers: { "content-type": "image/png" } });
    };
    assert.equal((await viewFilmImage({ nodeId: "other-node", call, fetchImage })).isError, true);
    assert.equal(fetched, 0);
    const result = await viewFilmImage({ nodeId: "image-node", call, fetchImage });
    assert.equal(fetched, 1);
    assert.equal(result.content[0].type, "image");
    assert.equal(result.content[0].data, png.toString("base64"));
});

test("audio extraction explicitly writes an MP3 muxer and filename rather than an MP4 container", async () => {
    const { buildExtractAudioArgs, buildSegmentTrimArgs } = await import("../web/src/lib/canvas/canvas-video-segment-args.ts");
    const extracted = buildExtractAudioArgs("libmp3lame", "0", "10");
    assert.equal(extracted.at(-1), "segment-output.mp3");
    assert.deepEqual(extracted.slice(-3, -1), ["-f", "mp3"]);
    assert.equal(buildSegmentTrimArgs("0", "10").at(-1), "segment-output.mp4");
});

test("film audio review provides the saved track only for the selected canvas audio node", async () => {
    const { viewFilmAudio } = await import("./film-image-review.mjs");
    const mp3 = Buffer.from([73, 68, 51, 4, 0, 0, 0, 0, 0, 0]);
    let fetched = 0;
    const call = async (_name, { nodeIds }) => ({ content: [{ type: "text", text: JSON.stringify({ resources: nodeIds[0] === "audio-node" ? [{ nodeId: "audio-node", nodeType: "audio", resourceId: "audio-resource", isReady: true }] : [] }) }] });
    const fetchAudio = async (url, options) => {
        fetched++;
        assert.equal(url, "http://127.0.0.1:18552/api/resources/audio-resource/file?direct=1");
        assert.equal(options.redirect, "error");
        return new Response(mp3, { headers: { "content-type": "audio/mpeg" } });
    };
    assert.equal((await viewFilmAudio({ nodeId: "other-node", call, fetchAudio })).isError, true);
    assert.equal(fetched, 0);
    const result = await viewFilmAudio({ nodeId: "audio-node", call, fetchAudio });
    assert.equal(fetched, 1);
    assert.equal(result.content[0].type, "audio");
    assert.equal(result.content[0].data, mp3.toString("base64"));
    const mislabeled = await viewFilmAudio({ nodeId: "audio-node", call,
        fetchAudio: async () => new Response(Buffer.from("0000001c6674797069736f6d", "hex"), { headers: { "content-type": "audio/mpeg" } }) });
    assert.equal(mislabeled.isError, true);
});
