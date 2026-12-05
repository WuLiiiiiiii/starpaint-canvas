import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync } from "node:fs";
import { connect } from "node:net";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const web = "http://127.0.0.1:18551", backend = "http://127.0.0.1:18552", agent = "http://127.0.0.1:18571";
const children = [];
let stopping = false;
function stop() {
    if (stopping) return;
    stopping = true;
    for (const child of children) if (child.exitCode === null) child.kill();
}
function occupied(port) {
    return new Promise(resolve => {
        const socket = connect({ host: "127.0.0.1", port });
        socket.once("connect", () => { socket.destroy(); resolve(true); });
        socket.once("error", () => resolve(false));
    });
}
async function ready(url) {
    for (let attempt = 0; attempt < 90; attempt++) {
        if (stopping) throw new Error("启动已停止");
        try { if ((await fetch(url, { signal: AbortSignal.timeout(1000), redirect: "error" })).ok) return; } catch {}
        await delay(500);
    }
    throw new Error(`服务启动超时: ${url}`);
}
function launch(label, executable, args, cwd = root) {
    const child = spawn(executable, args, { cwd, env, windowsHide: true, stdio: "inherit" });
    children.push(child);
    child.once("error", error => { console.error(`${label}: ${error.message}`); process.exitCode = 1; stop(); });
    child.once("exit", code => { if (!stopping) { console.error(`${label} 已退出 (${code})`); process.exitCode = 1; stop(); } });
    return child;
}
function initialize(script) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.execPath, [join(root, "runtime", script)], { cwd: root, env, windowsHide: true, stdio: "inherit" });
        children.push(child);
        child.once("error", reject);
        child.once("exit", code => code === 0 ? resolve() : reject(new Error(`${script} 失败 (${code})`)));
    });
}

const env = {
    ...process.env,
    CANVAS_BACKEND_ADDR: "127.0.0.1:18552",
    CANVAS_BACKEND_DATA_DIR: join(root, "data"),
    CANVAS_OFFICIAL_PLUGIN_DIR: join(root, "plugin-packages"),
    CANVAS_CORS_ORIGINS: web,
    CANVAS_SELF_USE_MODE: "1", CANVAS_PORTABLE_NO_LOGIN: "1", CANVAS_INLINE_MEDIA_URLS: "1",
    ENABLE_PROVIDER_PLUGINS: "false", CANVAS_AUTO_MIGRATE: "true",
    FRAMEFIELD_LOCAL_RUNTIME_CONFIG_DIR: join(root, "canvas-agent-config"),
    FRAMEFIELD_TRUSTED_WEB_ORIGINS: web,
    FRAMEFIELD_PORTABLE_BACKEND_API_URL: `${backend}/api`, PORT: "18571",
    PORTABLE_WEB_PORT: "18551", PORTABLE_API_TARGET: backend,
    YINGCE_RUNTIME_ROOT: root, CANVAS_PROJECT_ROOT: root,
};
if (!env.STARPAINT_CODEX_EXE) {
    try { env.STARPAINT_CODEX_EXE = execFileSync("where.exe", ["codex.exe"], { encoding: "utf8", windowsHide: true }).trim().split(/\r?\n/)[0]; } catch {}
}
process.once("SIGINT", stop);
process.once("SIGTERM", stop);
try {
    const exe = join(root, "backend", "server.next.exe");
    for (const required of [exe, join(root, "web", "dist", "index.html"), join(root, "canvas-agent", "node_modules", "@modelcontextprotocol", "sdk")]) {
        if (!existsSync(required)) throw new Error(`缺少启动文件，请先安装依赖并构建网页: ${required}`);
    }
    for (const port of [18551, 18552, 18571]) if (await occupied(port)) throw new Error(`端口 ${port} 已被占用；本程序不会停止其他进程。`);
    mkdirSync(env.CANVAS_BACKEND_DATA_DIR, { recursive: true });
    mkdirSync(env.FRAMEFIELD_LOCAL_RUNTIME_CONFIG_DIR, { recursive: true });
    launch("后端", exe, [], join(root, "backend"));
    await ready(`${backend}/api/health`);
    await initialize("bootstrap-brand.mjs");
    await initialize("bootstrap-skills.mjs");
    launch("画布 Agent", process.execPath, [join(root, "canvas-agent", "dist", "index.js")], join(root, "canvas-agent"));
    await ready(`${agent}/health`);
    launch("网页", process.execPath, [join(root, "runtime", "serve-web.mjs")]);
    await ready(web);
    console.log(`星绘画布已启动：${web}`);
    if (!env.STARPAINT_CODEX_EXE) console.warn("未发现 Codex 执行器，设置 STARPAINT_CODEX_EXE 后可使用 Agent 助手。");
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
    stop();
}
