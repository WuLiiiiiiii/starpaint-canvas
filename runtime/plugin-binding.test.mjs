import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(dirname(fileURLToPath(import.meta.url)));
const plugin = join(root, "plugins", "starpaint-canvas");

test("repository declares the installable Starpaint plugin and a contained stdio entry", () => {
    const marketplace = JSON.parse(readFileSync(join(root, ".agents", "plugins", "marketplace.json"), "utf8"));
    const entry = marketplace.plugins.find(item => item.name === "starpaint-canvas");
    assert.equal(resolve(root, entry.source.path), plugin);
    const manifest = JSON.parse(readFileSync(join(plugin, ".codex-plugin", "plugin.json"), "utf8"));
    const server = JSON.parse(readFileSync(join(plugin, manifest.mcpServers), "utf8")).mcpServers.starpaint_canvas;
    assert.equal(server.cwd, ".");
    assert.deepEqual(server.args, ["./scripts/start-mcp.mjs", "mcp"]);
    assert.ok(existsSync(resolve(plugin, server.args[0])));
    assert.equal(server.default_tools_approval_mode, "prompt");
});

test("launcher resolves the actual checkout and never accepts an unbound cached path", async () => {
    const { resolveProjectRoot } = await import("../plugins/starpaint-canvas/scripts/project-binding.mjs");
    const fakeCache = join(root, ".local", "unbound-test", "plugin");
    assert.equal(resolveProjectRoot(plugin, {}), root);
    assert.equal(resolveProjectRoot(fakeCache, { STARPAINT_RUNTIME_ROOT: root }), root);
    assert.throws(() => resolveProjectRoot(fakeCache, {}), /绑定|安装/);
    assert.throws(() => resolveProjectRoot(fakeCache, { STARPAINT_RUNTIME_ROOT: "relative" }), /绝对路径/);
});

test("the published plugin setup keeps its workstation binding out of Git", () => {
    const ignore = readFileSync(join(root, ".gitignore"), "utf8");
    assert.match(ignore, /plugins\/starpaint-canvas\/binding\.local\.json/);
    assert.ok(existsSync(join(root, "runtime", "install-codex-plugin.mjs")));
});
