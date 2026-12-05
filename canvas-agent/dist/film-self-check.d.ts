import type { CanvasSnapshot } from "./types.js";
type RecordValue = Record<string, any>;
type Status = "passed" | "failed" | "uncertain";
type Check = {
    name: string;
    status: Status;
    reason: string;
};
export type SelfCheckDependencies = {
    readRun: (runId: string) => Promise<unknown>;
    probe: (resourceId: string, fullDecode: boolean) => Promise<unknown>;
};
export declare function auditFilmWorkflow(snapshot: CanvasSnapshot, input: RecordValue, dependencies: SelfCheckDependencies): Promise<{
    schemaVersion: number;
    checkedAt: string;
    canvasId: string | undefined;
    canvasRevision: number | undefined;
    runId: any;
    runRevision: any;
    status: Status;
    readyForDelivery: boolean;
    scope: string;
    mediaCount: number;
    uniqueResources: number;
    probedResources: number;
    omittedResourceIds: string[];
    summary: {
        passed: number;
        failed: number;
        uncertain: number;
    };
    stageChecks: Check[];
    mediaReports: {
        nodeId: string;
        title: string;
        type: import("./types.js").CanvasNodeType;
        resourceId: string;
        status: Status;
        checks: Check[];
        facts: RecordValue | undefined;
        reviewStepKeys: string[];
    }[];
    pendingSteps: {
        stepKey: any;
        status: any;
        reason: any;
    }[];
    pendingReviews: {
        nodeId: string;
        resourceId: string;
        type: import("./types.js").CanvasNodeType;
        missing: string[];
        suggestedTools: string[];
    }[];
    pluginReports: {
        nodeId: string;
        plugin: string;
        sourceNodeIds: string[];
        status: any;
        reportAvailable: boolean;
        taskIds: string[];
        summary: string;
        issues: {
            id: any;
            category: any;
            title: string;
            explanation: string;
            severity: any;
            confidence: any;
            verification: any;
            target: any;
            suggestion: any;
        }[];
        productionPass: boolean;
    }[];
    limitations: string[];
}>;
export declare function readQualityPluginReports(snapshot: CanvasSnapshot, nodeIds?: unknown): {
    nodeId: string;
    plugin: string;
    sourceNodeIds: string[];
    status: any;
    reportAvailable: boolean;
    taskIds: string[];
    summary: string;
    issues: {
        id: any;
        category: any;
        title: string;
        explanation: string;
        severity: any;
        confidence: any;
        verification: any;
        target: any;
        suggestion: any;
    }[];
    productionPass: boolean;
}[];
export {};
