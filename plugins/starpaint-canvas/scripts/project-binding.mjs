import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join, resolve } from "node:path";

function verifyProject(root) {
    if (typeof root !== "string" || !isAbsolute(root)) throw new Error("星绘运行目录必须为绝对路径");
    const path = resolve(root);
    for (const file of ["runtime/start-local.mjs", "web/package.json", "canvas-agent/dist/index.js"]) {
        if (!existsSync(join(path, file))) throw new Error("星绘项目绑定无效，请在最新项目目录重新运行插件安装命令");
    }
    return path;
}

export function resolveProjectRoot(pluginRoot, env = process.env) {
    if (env.STARPAINT_RUNTIME_ROOT) return verifyProject(env.STARPAINT_RUNTIME_ROOT);
    const binding = join(pluginRoot, "binding.local.json");
    if (existsSync(binding)) {
        let data;
        try { data = JSON.parse(readFileSync(binding, "utf8")); }
        catch { throw new Error("星绘本机绑定配置无效，请重新安装插件"); }
        return verifyProject(data.projectRoot);
    }
    const source = resolve(pluginRoot, "../..");
    if (existsSync(join(source, "runtime/start-local.mjs"))) return verifyProject(source);
    throw new Error("星绘插件尚未绑定本机项目，请在项目根目录运行 node runtime/install-codex-plugin.mjs");
}
