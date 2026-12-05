const audioCapabilityFields = [
    "tts",
    "voiceDesign",
    "voiceReference",
    "ambientSound",
    "soundEffects",
    "music",
    "speechRecognition",
    "alignment",
];
const audioCapabilityStatuses = new Set(["configured", "unsupported", "unknown"]);
export function normalizeFilmModelCatalog(value, request) {
    if (!isRecord(value) || !Array.isArray(value.models))
        return value;
    const normalized = {
        ...value,
        models: value.models.map((candidate) => {
            if (!isRecord(candidate) || candidate.capability !== "audio")
                return candidate;
            const supports = isRecord(candidate.supports) ? candidate.supports : {};
            const capabilities = isRecord(supports.audioCapabilities) ? supports.audioCapabilities : {};
            const audioCapabilities = { ...capabilities };
            for (const field of audioCapabilityFields) {
                if (!audioCapabilityStatuses.has(String(audioCapabilities[field] ?? "")))
                    audioCapabilities[field] = "unknown";
            }
            return { ...candidate, supports: { ...supports, audioCapabilities } };
        }),
    };
    const requestedModel = typeof request?.model === "string" ? request.model.trim() : "";
    const requestedCapability = typeof request?.capability === "string" ? request.capability.trim() : "";
    if (requestedModel && requestedCapability) {
        const compatible = modelCatalogModelSupportsCapability(normalized, requestedModel, requestedCapability);
        if (compatible !== undefined) {
            normalized.requestedCompatible = compatible;
            normalized.requestedSubmissionReady = compatible && normalized.requestedSubmissionReady !== false;
        }
    }
    return normalized;
}
/** Return false when a known catalog entry cannot serve the requested mode. */
export function modelCatalogModelSupportsCapability(value, requestedModel, capability) {
    if (!isRecord(value) || !Array.isArray(value.models))
        return undefined;
    const requested = canonicalModelName(requestedModel);
    const entry = value.models.find((candidate) => isRecord(candidate) && modelCandidateMatches(candidate, requested));
    if (!entry)
        return undefined;
    if (String(entry.capability || "").toLowerCase() !== capability.toLowerCase())
        return false;
    if (!Array.isArray(value.compatible))
        return true;
    return value.compatible.some((candidate) => isRecord(candidate) && modelCandidateMatches(candidate, requested));
}
function modelCandidateMatches(candidate, requested) {
    return [candidate.value, candidate.name, candidate.modelKey, candidate.model]
        .filter((value) => typeof value === "string")
        .some((value) => canonicalModelName(value) === requested);
}
function canonicalModelName(value) {
    const trimmed = value.trim().toLowerCase();
    const separator = trimmed.lastIndexOf("::");
    return separator >= 0 ? trimmed.slice(separator + 2) : trimmed;
}
function isRecord(value) {
    return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
