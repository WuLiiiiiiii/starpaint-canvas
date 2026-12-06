import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { resolveProjectRoot } from "./project-binding.mjs";

try {
    const pluginRoot = dirname(dirname(fileURLToPath(import.meta.url)));
    const root = resolveProjectRoot(pluginRoot);
    const configDir = join(root, "canvas-agent-config");
    let config;
    try { config = JSON.parse(readFileSync(join(configDir, "canvas-agent.json"), "utf8")); }
    catch { throw new Error("请先运行 node runtime/start-local.mjs，启动星绘本地服务"); }
    if (config.url !== "http://127.0.0.1:18571" || config.portableBackendApiUrl !== "http://127.0.0.1:18552/api" || typeof config.token !== "string" || !config.token) {
        throw new Error("本机画布控制配置不符合星绘地址，请核对对应项目的启动状态");
    }
    process.env.FRAMEFIELD_LOCAL_RUNTIME_CONFIG_DIR = configDir;
    process.env.YINGCE_RUNTIME_ROOT = root;
    process.env.CANVAS_PROJECT_ROOT = root;
    const entry = await import(pathToFileURL(join(root, "canvas-agent", "dist", "mcp-server.js")).href);
    await entry.startMcpServer();
} catch (error) {
    // stdio stdout is reserved for the MCP protocol. Do not print credentials.
    console.error(`星绘 MCP 无法启动：${error.message !== undefined && /^(星绘|本机画布|请先)/.test(error.message) ? error.message : "本地 Agent 依赖或程序未就绪，请检查安装和启动。"}`);
    process.exitCode = 1;
}
