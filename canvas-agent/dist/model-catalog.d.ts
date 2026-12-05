export declare function normalizeFilmModelCatalog(value: unknown, request?: {
    model?: unknown;
    capability?: unknown;
}): unknown;
/** Return false when a known catalog entry cannot serve the requested mode. */
export declare function modelCatalogModelSupportsCapability(value: unknown, requestedModel: string, capability: string): boolean | undefined;
