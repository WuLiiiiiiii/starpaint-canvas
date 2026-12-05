import type { LocalRuntimeModule } from "../local-runtime.js";
export type CutoutRuntimePaths = {
    pythonPath: string;
    scriptPath: string;
    hfHome: string;
    modelId: string;
    configured: boolean;
    modelCached: boolean;
    reason?: "python_missing" | "worker_missing";
};
export type CutoutRuntimeStatus = {
    configured: boolean;
    modelCached: boolean;
    loaded: boolean;
    device: "cpu";
    modelId: string;
    reason?: string;
};
type CutoutWorkerSuccess = {
    ok: true;
    requestId: string;
    mimeType: "image/png";
    width: number;
    height: number;
    modelId: string;
    device: "cpu";
    pngBase64: string;
};
export declare class CutoutRuntimeError extends Error {
    readonly code: string;
    readonly statusCode: number;
    constructor(code: string, message: string, statusCode?: number);
}
export declare function createCutoutEstimationHttpModule(): LocalRuntimeModule;
export declare function resolveCutoutRuntimePaths(env?: NodeJS.ProcessEnv): CutoutRuntimePaths;
export declare class CutoutEstimationWorker {
    private paths;
    private child?;
    private stdoutBuffer;
    private stderrBuffer;
    private requestCounter;
    private loaded;
    private readonly pending;
    status(): CutoutRuntimeStatus;
    run(input: {
        dataUrl: string;
    }): Promise<CutoutWorkerSuccess>;
    dispose(): void;
    private ensureChild;
    private refreshPaths;
    private consumeStdout;
    private handleChildExit;
    private rejectPending;
}
export declare function validateCutoutDataUrl(value: string): void;
export {};
