import { readFile } from "node:fs/promises";
const origin = "http://127.0.0.1:18552/api";
async function api(path, options = {}) {
    const response = await fetch(origin + path, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
    const result = await response.json();
    if (!response.ok || result.code !== 0) throw new Error(`外观初始化失败：${path} (${response.status})`);
    return result.data;
}
const { appearance } = await api("/public/appearance");
// Do not overwrite an existing user's branding.
if (!appearance.configured) {
    const logo = await readFile(new URL("../plugins/starpaint-canvas/assets/icon.png", import.meta.url));
    const form = new FormData();
    form.set("file", new Blob([logo], { type: "image/png" }), "starpaint-logo.png");
    const { resource } = await api("/admin/settings/appearance/assets/logo", { method: "POST", body: form });
    await api("/admin/settings/appearance", {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ brandName: "星绘", brandSlug: "xinghui", seoTitle: "星绘", seoDescription: "星绘，面向 AI 影视与短剧创作的工作台。", logoResourceId: resource.id, logoFrameEnabled: false, skinId: "classic", icpFilingEnabled: false, icpFilingNumber: "" }),
    });
}
