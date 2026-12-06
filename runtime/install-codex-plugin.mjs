import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const pluginRoot = join(root, "plugins", "starpaint-canvas");
const selector = "starpaint-canvas@starpaint-project";
const executable = process.env.STARPAINT_CODEX_EXE || (() => {
    try { return execFileSync("where.exe", ["codex.exe"], { encoding: "utf8", windowsHide: true }).trim().split(/\r?\n/)[0]; }
    catch { return "codex"; }
})();
function codex(args) {
    const result = spawnSync(executable, args, { cwd: root, stdio: "inherit", windowsHide: true });
    if (result.error || result.status !== 0) throw new Error(`Codex ${args.slice(0, 2).join(" ")} 未成功；请确认 Codex 已安装，并核对是否已有同名插件目录。`);
}
try {
    if (!existsSync(join(root, "canvas-agent", "node_modules", "@modelcontextprotocol", "sdk"))) throw new Error("请先按 README 安装 Canvas Agent 依赖");
    // This is a local pointer only; the target path (not credentials or token) is ignored by Git.
    writeFileSync(join(pluginRoot, "binding.local.json"), JSON.stringify({ projectRoot: root }, null, 2) + "\n", { mode: 0o600 });
    codex(["plugin", "marketplace", "add", root]);
    codex(["plugin", "add", selector, "--json"]);
    console.log(`已注册 ${selector}，本机项目：${root}\n启动星绘并在新 Codex 对话中选择 @星绘画布。工具仍采用原有审批与制作预算。`);
} catch (error) {
    console.error(error.message);
    process.exitCode = 1;
}
