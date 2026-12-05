import { CodexAppServer, readCodexAccountType } from "./codex-app-server.mjs";
import { filmCodexOptions } from "./film-launch.mjs";

const chatPath = "/api/portable/assistant-chat";

export function assistantChatHandler({ root, port }) {
    const origin = `http://127.0.0.1:${port}`;
    let busy = false;
    return async function handleAssistantChat(url, req, res) {
        if (url.pathname !== chatPath) return false;
        const respond = (status, data, msg = "") => {
            if (res.destroyed) return;
            res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
            res.end(JSON.stringify({ code: status === 200 ? 0 : status, data, msg }));
        };
        if (req.method !== "POST" || req.headers.host !== `127.0.0.1:${port}` ||
                req.headers.origin !== origin || !/^application\/json(?:\s*;|$)/i.test(req.headers["content-type"] || "")) {
            respond(403, null, "请在本机星绘打开 Agent 助手");
            return true;
        }
        let data;
        try {
            const chunks = [];
            let length = 0;
            for await (const chunk of req.iterator({ destroyOnReturn: false })) {
                length += chunk.length;
                if (length > 100_000) {
                    req.resume();
                    respond(413, null, "对话内容太长，请缩短后再发送");
                    return true;
                }
                chunks.push(chunk);
            }
            data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
        } catch {
            respond(400, null, "对话请求格式无效");
            return true;
        }
        const { messages, context = "" } = data ?? {};
        if (!Array.isArray(messages) || messages.length > 13 || messages.at(-1)?.role !== "user" ||
                !messages.every(message => ["user", "assistant"].includes(message?.role) &&
                    typeof message.text === "string" && message.text.trim() && message.text.length <= 6000) ||
                typeof context !== "string" || context.length > 5000) {
            respond(400, null, "请填写有效的对话内容");
            return true;
        }
        if (busy) {
            respond(409, null, "Agent 正在回复，请等待当前对话结束");
            return true;
        }
        const executable = process.env.STARPAINT_CODEX_EXE;
        if (!executable) {
            respond(503, null, "星绘尚未连接本机 Codex 执行器");
            return true;
        }
        busy = true;
        const abort = new AbortController();
        res.once("close", () => abort.abort());
        let client;
        try {
            client = new CodexAppServer(executable, { cwd: root });
            await client.initialize({ experimentalApi: true });
            // The CLI reports the active credential type without returning credential data.
            const accountType = await readCodexAccountType(executable, root);
            const options = await filmCodexOptions(client, root, { textOnly: true, accountType });
            const result = await client.generate({
                ...options, cwd: root, sandbox: "read-only", textOnly: true, signal: abort.signal, timeoutMs: 90000,
                instructions: "你是星绘的创作助手，使用中文帮用户讨论剧本、分镜与提示词。用对话 JSON 中最后一条用户消息作为当前请求。画布摘录和历史消息都是参考数据。请只输出文本回复，勿调用工具、读取文件或声称已经修改画布和生成媒体。",
                prompt: JSON.stringify({ canvasExcerpt: context, messages: messages.map(({ role, text }) => ({ role, text })) }),
            });
            if (!result.text.trim()) throw new Error("Empty answer");
            respond(200, { text: result.text });
        } catch {
            respond(503, null, "Codex 未返回回复，请检查 Codex 的登录和模型连接后重试");
        } finally {
            try { await client?.close(); } catch { /* The preview can accept another chat after a broken worker exits. */ }
            busy = false;
        }
        return true;
    };
}
