import { useEffect, useRef, useState } from "react";
import { Alert, Button, Input } from "antd";

import { http } from "@/services/api/request";
import type { CanvasAssistantMessage } from "@/types/canvas";

type ChatText = { role: "user" | "assistant"; text: string };

export function CanvasAgentChat({ messages, context, prefill, onReply }: {
    messages: CanvasAssistantMessage[];
    context: string;
    prefill: string;
    onReply: (prompt: string, reply: string) => void;
}) {
    const [draft, setDraft] = useState(prefill);
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState("");
    const pending = useRef<AbortController | null>(null);
    const end = useRef<HTMLDivElement>(null);
    useEffect(() => () => pending.current?.abort(), []);
    useEffect(() => {
        end.current?.scrollIntoView({ block: "nearest" });
    }, [busy, messages.length]);
    useEffect(() => {
        if (prefill) setDraft(value => value === prefill || value.includes(prefill) ? value : `${value} ${prefill}`.trimStart());
    }, [prefill]);

    async function submit() {
        const text = draft.trim();
        if (!text || pending.current) return;
        const controller = new AbortController();
        pending.current = controller;
        setBusy(true);
        setError("");
        const history = messages.flatMap<ChatText>(message =>
            (message.role === "user" || message.role === "assistant") && message.text.trim()
                ? [{ role: message.role, text: message.text.slice(0, 6000) }] : []);
        try {
            const reply = await http.post<{ text: string }>("/portable/assistant-chat", {
                context, messages: [...history.slice(-12), { role: "user", text }],
            }, { timeout: 150_000, signal: controller.signal });
            if (controller.signal.aborted) return;
            onReply(text, reply.text);
            setDraft("");
        } catch (cause) {
            if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "未收到回复");
        } finally {
            pending.current = null;
            if (!controller.signal.aborted) setBusy(false);
        }
    }

    return <div className="border-b px-3 py-3">
        <div className="max-h-[32dvh] space-y-2 overflow-y-auto" role="log" aria-label="Agent 对话">
            {messages.filter(message => message.role === "user" || message.role === "assistant").map(message =>
                <div key={message.id} className={`whitespace-pre-wrap break-words rounded-lg px-3 py-2 text-sm ${message.role === "user" ? "bg-foreground/10" : "bg-foreground/5"}`}>
                    <div className="mb-1 text-xs font-medium">{message.role === "user" ? "你" : "星绘 Agent"}</div>
                    {message.text}
                </div>
            )}
            {busy && <div role="status" className="py-1 text-xs text-foreground/65">Codex 正在回复…</div>}
            <div ref={end} />
        </div>
        <form className="mt-2 flex flex-col gap-2" onSubmit={event => { event.preventDefault(); void submit(); }}>
            <Input.TextArea aria-label="Agent 输入" placeholder="讨论剧本、分镜或提示词…" autoSize={{ minRows: 2, maxRows: 5 }}
                maxLength={6000} value={draft} disabled={busy} onChange={event => setDraft(event.target.value)} />
            <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-foreground/65">通过 Codex 回复，可参考已选文本节点。</span>
                <Button size="small" type="primary" htmlType="submit" loading={busy} disabled={!draft.trim()}>发送</Button>
            </div>
            {error && <Alert type="warning" showIcon title={error} />}
        </form>
    </div>;
}
