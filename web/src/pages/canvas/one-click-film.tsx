import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { Alert, Button, Checkbox, Form, Input, InputNumber, Modal } from "antd";
import { Film } from "lucide-react";

import { http } from "@/services/api/request";
import { resourceFileUrl } from "@/services/api/resources";
import { useCanvasStore } from "@/stores/canvas/use-canvas-store";

const route = "/portable/one-click-film";
type FilmApproval = {
    id: string;
    tool: string;
    parameters: string;
    requiresQuote: boolean;
    estimate: number | null;
    remainingBudget: number;
};
type FilmJob = {
    id: string; status: string; stage?: string; message?: string; resourceId?: string; previewResourceId?: string; approvals?: FilmApproval[];
    runId?: string; canResume?: boolean; needsAuthorization?: boolean; remainingBudget?: number; canvasTitle?: string;
};
type FilmState = { job: FilmJob | null; activeCanvasId: string | null; activeCanvasTitle: string | null };
type FilmForm = { script?: string; budgetLimit: number; authorized: boolean };

function isFilmRunning(job?: FilmJob | null) {
    return job?.status === "制作中" || job?.status === "回读成片";
}

function FilmApprovalCard({ approval, jobId, canvasId, onDecided }: {
    approval: FilmApproval;
    jobId: string;
    canvasId: string;
    onDecided: () => void;
}) {
    const [quoteConfirmed, setQuoteConfirmed] = useState(false);
    const [quotedCost, setQuotedCost] = useState<number | null>(approval.estimate);
    const decision = useMutation({
        mutationFn: (allowed: boolean) => http.post(`${route}/approval`, {
            jobId, canvasId, approvalId: approval.id, allowed, quoteConfirmed, quotedCost,
        }),
        onSuccess: onDecided,
    });
    const needsQuote = approval.requiresQuote;
    const validQuote = quoteConfirmed && quotedCost !== null && Number.isSafeInteger(quotedCost) &&
        quotedCost > 0 && quotedCost <= approval.remainingBudget;

    return <div className="mb-4 space-y-2 rounded-lg border border-border p-3">
        <div className="font-medium">Codex 等待确认</div>
        <div className="select-text break-all text-sm">{approval.tool}</div>
        <details>
            <summary className="cursor-pointer text-sm">查看工具参数</summary>
            <pre className="mt-1 max-h-40 overflow-auto whitespace-pre-wrap break-all text-xs">{approval.parameters}</pre>
        </details>
        {needsQuote && <div className="space-y-2 text-sm">
            <div>本轮剩余预算 {approval.remainingBudget} 微单位</div>
            {approval.estimate === null ? <InputNumber aria-label="本次报价（微单位）" placeholder="填写上游报价（微单位）"
                className="!w-full" min={1} max={approval.remainingBudget} precision={0} value={quotedCost} onChange={setQuotedCost} />
                : <div>本次预估 {approval.estimate} 微单位</div>}
            <Checkbox checked={quoteConfirmed} onChange={event => setQuoteConfirmed(event.target.checked)}>我已核对上游实际报价</Checkbox>
        </div>}
        {decision.isError && <Alert type="warning" showIcon title={decision.error.message} />}
        <div className="flex gap-2">
            <Button loading={decision.isPending} onClick={() => decision.mutate(false)}>拒绝</Button>
            <Button type="primary" disabled={decision.isPending || (needsQuote && !validQuote)} onClick={() => decision.mutate(true)}>仅允许本次</Button>
        </div>
    </div>;
}

export function FilmTrigger({ canvasId, onOpen, compact = false }: { canvasId?: string; onOpen: () => void; compact?: boolean }) {
    return <Button type="primary" size={compact ? "small" : "middle"} icon={<Film className="size-4" />}
        aria-label="一键成片" title={compact ? "一键成片" : undefined} onClick={onOpen} disabled={!canvasId}>
        {compact ? undefined : "一键成片"}
    </Button>;
}

export function OneClickFilm({ canvasId, open, onClose }: { canvasId: string; open: boolean; onClose: () => void }) {
    const [monitorCanvasId, setMonitorCanvasId] = useState<string | null>(null);
    const statusCanvasId = monitorCanvasId ?? canvasId;
    const query = useQuery({
        queryKey: ["one-click-film", statusCanvasId],
        queryFn: ({ signal }) => http.get<FilmState>(route, { params: { canvasId: statusCanvasId, withActive: 1 }, signal }),
        enabled: open && Boolean(statusCanvasId),
        staleTime: 0,
        refetchInterval: ({ state }) => isFilmRunning(state.data?.job) || state.data?.activeCanvasId ? 2000 : false,
    });
    const start = useMutation({
        mutationFn: (value: FilmForm | { resumeRunId: string; budgetLimit?: number; authorized: true }) =>
            http.post<FilmJob>(route, { ...value, canvasId, automatic: true }, { timeout: 25_000 }),
        onSettled: () => query.refetch(),
    });
    const job = query.data?.job;
    const activeCanvasId = query.data?.activeCanvasId;
    const otherCanvasId = monitorCanvasId ?? activeCanvasId;
    const libraryTitle = useCanvasStore(state => state.projects.find(project => project.id === otherCanvasId)?.title);
    const otherCanvasTitle = libraryTitle || (monitorCanvasId ? job?.canvasTitle : query.data?.activeCanvasTitle);
    const running = isFilmRunning(job);
    const approval = job?.approvals?.[0];
    const runId = job?.runId;
    const playbackResourceId = job?.resourceId ?? job?.previewResourceId;

    return <Modal open={open} onCancel={() => { setMonitorCanvasId(null); onClose(); }} title="一键成片" footer={null} destroyOnHidden
            styles={{ body: { maxHeight: "min(70dvh, 640px)", overflowY: "auto" } }}>
            {monitorCanvasId ? (
                <div className="mb-3 space-y-2">
                    <div className="break-words font-medium">{otherCanvasTitle || monitorCanvasId}</div>
                    <Button onClick={() => setMonitorCanvasId(null)}>返回当前画布的制作</Button>
                    {query.isPending && <div role="status">正在读取任务状态…</div>}
                    {!job && query.isSuccess && <Alert type="info" showIcon title="此画布已无运行中的制作" />}
                    {approval && <Alert type="warning" showIcon title="等待人工审批" description="请切回这张画布原来的标签页进行审批。" />}
                </div>
            ) : activeCanvasId ? (
                <Alert className="mb-3" type="info" showIcon title="已有一键成片在运行"
                    description={<div className="space-y-2">
                        <div className="break-words">{otherCanvasTitle || activeCanvasId}</div>
                        <Button onClick={() => setMonitorCanvasId(activeCanvasId)}>查看运行中的任务</Button>
                    </div>} />
            ) : null}
            {job && (
                <Alert className="mb-3" showIcon type={job.status === "已完成" ? "success" : "info"}
                    title={running ? job.stage || job.status : job.status} description={job.message} />
            )}
            {!monitorCanvasId && approval && job && <FilmApprovalCard key={approval.id} approval={approval} jobId={job.id} canvasId={canvasId}
                onDecided={() => { void query.refetch(); }} />}
            {!monitorCanvasId && playbackResourceId && <div className="mb-4 space-y-2">
                {!job?.resourceId && <div className="text-sm text-muted-foreground">成片预览 · 待验收</div>}
                <video className="w-full rounded-lg" controls playsInline preload="metadata" src={resourceFileUrl(playbackResourceId)} />
            </div>}
            {query.isError && <Alert className="mb-3" showIcon type="warning" title={query.error.message} />}
            {start.isError && <Alert className="mb-3" showIcon type="warning" title={start.error.message} />}
            {!monitorCanvasId && runId && job?.canResume && <div className="space-y-3">
                <div className="text-sm">{job.needsAuthorization ? "确认原计划预算" : "沿用原授权，剩余预算"} {job.remainingBudget} 微单位。本轮按画布范围自动审批。</div>
                <Button type="primary" loading={start.isPending} disabled={query.isError || !!activeCanvasId}
                    onClick={() => start.mutate({ resumeRunId: runId, budgetLimit: job.needsAuthorization ? job.remainingBudget : undefined, authorized: true })}>
                    {job.needsAuthorization ? "确认预算并继续" : job.previewResourceId ? "继续验收" : "继续原制作"}
                </Button>
            </div>}
            {!monitorCanvasId && !runId && <Form<FilmForm> layout="vertical" onFinish={(value) => start.mutate(value)}
                disabled={query.isPending || query.isError || running || start.isPending || !!activeCanvasId}>
                <Form.Item label="剧本或创意（选填）" name="script">
                    <Input.TextArea autoSize={{ minRows: 2, maxRows: 6 }} maxLength={16000}
                        placeholder="留空会沿用画布剧本；空画布由 Codex 编写" />
                </Form.Item>
                <Form.Item label="本轮制作预算（渠道微单位）" name="budgetLimit" rules={[{ required: true, message: "请填写预算" }]}>
                    <InputNumber min={1} precision={0} className="!w-full" />
                </Form.Item>
                <Form.Item name="authorized" valuePropName="checked" rules={[{ validator: (_, value) =>
                    value ? Promise.resolve() : Promise.reject(new Error("请确认本轮模型调用授权")) }]}>
                    <Checkbox>同意在本画布按本轮预算自动执行，渠道付费步骤需可核验报价</Checkbox>
                </Form.Item>
                <Button type="primary" htmlType="submit" loading={start.isPending}>启动制作</Button>
            </Form>}
        </Modal>;
}
