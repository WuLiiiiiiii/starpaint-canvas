const quoteOrigin = "https://open.easyframe.cn";
const supportedModels = new Set(["minimax-h3-base", "minimax-h3-fast"]);
const resolutions = ["480p", "720p"];
const amountMicros = (price) => {
    if (typeof price !== "number" || !Number.isFinite(price) || price <= 0) return undefined;
    const micros = Math.round(price * 1_000_000);
    return Number.isSafeInteger(micros) && micros > 0 ? micros : undefined;
};

export async function readEasyframeFilmQuotes(db, fetchCatalog = fetch) {
    const routes = db.prepare(`
        SELECT m.id, m.channel_id, m.model_key, m.provider_model_key, m.capability_version AS version
        FROM channel_models m JOIN model_channels c ON c.id = m.channel_id
        WHERE m.enabled = 1 AND m.deleted_at IS NULL AND c.enabled = 1 AND c.deleted_at IS NULL
          AND m.capability = 'video' AND m.protocol = 'easyframe-h3-mini'
          AND rtrim(c.base_url, '/') = ?
          AND NOT EXISTS (
              SELECT 1 FROM channel_model_price_tiers t
              WHERE t.channel_model_id = m.id AND t.enabled = 1 AND t.deleted_at IS NULL
                AND t.provider_model_key != m.provider_model_key
          )
    `).all(quoteOrigin).filter(route => supportedModels.has(route.provider_model_key) && route.version > 0);
    if (!routes.length) return [];
    try {
        const response = await fetchCatalog(quoteOrigin + "/v1/model-capabilities", {
            redirect: "error", signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) return [];
        const { data } = await response.json();
        if (!Array.isArray(data)) return [];
        return routes.flatMap(route => {
            const model = data.find(item => item.id === route.provider_model_key);
            const billing = model?.billing;
            if (model?.available !== true || billing?.currency !== "CNY" || billing.unit !== "output_second" ||
                    billing.aspect_ratio_independent !== true) return [];
            const prices = Object.fromEntries(resolutions.map(resolution =>
                [resolution, amountMicros(billing.price_per_second_cny?.[resolution])]).filter(([, price]) => price));
            if (!Object.keys(prices).length) return [];
            return [{ model: route.channel_id + "::" + route.model_key, providerModel: route.provider_model_key,
                revision: route.id + ":" + route.version, prices }];
        });
    } catch {
        return [];
    }
}

function resolutionKey(value) {
    return String(value ?? "").trim().toLowerCase().replace(/^(480|720)$/, "$1p");
}

export function quoteEasyframeFilmStep(quotes, args) {
    const task = args?.task;
    const input = task?.input;
    if (task?.type !== "canvas_video" || input?.mode !== "video" || task.logicalModelId || input.logicalModelId) return;
    const route = quotes.find(quote => quote.model === task.model && quote.revision === args.capabilityRevision);
    const config = input.config;
    if (!route || !config || (config.model && ![route.model, route.providerModel].includes(config.model))) return;
    const seconds = Number(config.videoSeconds);
    const resolution = resolutionKey(config.vquality);
    const price = route.prices[resolution];
    if (!price || !Number.isInteger(seconds) || seconds < 5 || seconds > 15) return;
    // Reject competing values before native normalization can choose a different duration or resolution.
    for (const source of [input, input.capabilityOptions, input.options, config]) {
        if (!source) continue;
        if ([source.videoSeconds, source.durationSeconds, source.requestedDurationSeconds]
                .some(value => value !== undefined && Number(value) !== seconds) ||
            [source.videoResolution, source.resolution, source.vquality]
                .some(value => value !== undefined && resolutionKey(value) !== resolution)) return;
    }
    return price * seconds;
}
