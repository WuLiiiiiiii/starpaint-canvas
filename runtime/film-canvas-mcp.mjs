import { McpServer } from "../canvas-agent/node_modules/@modelcontextprotocol/sdk/dist/esm/server/mcp.js";
import { StdioServerTransport } from "../canvas-agent/node_modules/@modelcontextprotocol/sdk/dist/esm/server/stdio.js";
import { AGENT_PROMPT, VERSION, loadConfig } from "../canvas-agent/dist/config.js";
import { registerMcpTools } from "../canvas-agent/dist/mcp-server.js";
import { toolInputSchemas } from "../canvas-agent/dist/schemas.js";
import { createScopedFilmCaller, excludedFilmTools } from "./film-canvas-scope.mjs";
import { viewFilmImage, viewFilmAudio } from "./film-image-review.mjs";

const canvasId = process.argv[2];
if (!canvasId || !/^[\w-]{1,80}$/.test(canvasId)) throw new Error("缺少一键成片目标画布");
const config = loadConfig();
if (config.url !== "http://127.0.0.1:18571" || config.portableBackendApiUrl !== "http://127.0.0.1:18552/api") {
    throw new Error("一键成片本机连接配置不匹配");
}
const server = new McpServer({ name: "starpaint-film", version: VERSION }, {
    instructions: AGENT_PROMPT + "\n本会话的所有制作工具固定在启动时选择的星绘画布。",
});
const handlers = new Map();
const call = createScopedFilmCaller({
    canvasId,
    invoke: (name, args) => handlers.get(name)(args),
    async readNative(collection, id) {
        const r = await fetch(`${config.portableBackendApiUrl}/${collection}/${encodeURIComponent(id)}`, {
            redirect: "error", signal: AbortSignal.timeout(5000),
        });
        if (!r.ok) return null;
        const envelope = await r.json();
        return envelope.code === 0 ? envelope.data : null;
    },
});
registerMcpTools({
    registerTool(name, definition, handler) {
        handlers.set(name, handler);
        if (!excludedFilmTools.has(name)) server.registerTool(name, definition, input => call(name, input));
    },
}, config);
server.registerTool("film_view_image", {
    description: "按当前画布图片节点 ID 读取真实 PNG/JPEG 原图，向模型提供视觉输入。读取本身不代表已验收。",
    inputSchema: { nodeId: toolInputSchemas.canvas_get_node.shape.id.max(120) },
    annotations: { readOnlyHint: true },
}, ({ nodeId }) => viewFilmImage({ nodeId, call }));
server.registerTool("film_listen_audio", {
    description: "按当前画布已保存音频节点 ID 读取真实 MP3/WAV 音频，返回 MCP 音频内容。只有确实听到音轨才可登记听审通过；读取或解码不是听审。",
    inputSchema: { nodeId: toolInputSchemas.canvas_get_node.shape.id.max(120) },
    annotations: { readOnlyHint: true },
}, ({ nodeId }) => viewFilmAudio({ nodeId, call }));
await server.connect(new StdioServerTransport());
