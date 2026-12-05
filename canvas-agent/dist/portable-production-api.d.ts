export declare class PortableProductionApi {
    private readonly request;
    private readonly baseUrl;
    constructor(baseUrl: string, request?: typeof fetch);
    call(tool: "film_get_run" | "film_submit_step", input: Record<string, unknown>, canvas?: {
        canvasId: string;
        domainProjectId?: string;
    }): Promise<unknown>;
    private assertPortableSelfUseBackend;
    private get;
    private post;
    private send;
}
