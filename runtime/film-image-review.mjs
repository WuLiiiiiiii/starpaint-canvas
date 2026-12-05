const pngHeader = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const maxMediaBytes = 8 * 1024 * 1024;
const failed = (text) => ({ isError: true, content: [{ type: "text", text }] });
const imageFormats = {
    "image/png": bytes => bytes.subarray(0, pngHeader.length).equals(pngHeader),
    "image/jpeg": bytes => bytes.length > 3 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255,
};
const isMp3 = bytes => bytes.length > 3 && (bytes.toString("ascii", 0, 3) === "ID3" || (bytes[0] === 255 && (bytes[1] & 0xe0) === 0xe0));
const audioFormats = {
    "audio/mpeg": isMp3,
    "audio/mp3": isMp3,
    "audio/wav": bytes => bytes.length >= 12 && bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WAVE",
};

async function viewFilmMedia({ nodeId, call, fetchMedia, type, formats, label }) {
    try {
        const result = await call("canvas_get_resources", { nodeIds: [nodeId], limit: 1 });
        if (result.isError) return result;
        const { resources } = JSON.parse(result.content[0].text);
        const ref = resources?.find(item => item.nodeId === nodeId && item.nodeType === type && item.isReady);
        if (!ref || typeof ref.resourceId !== "string" || !/^[\w-]{1,80}$/.test(ref.resourceId)) {
            return failed(`当前画布的指定节点没有就绪的${label}资源。`);
        }
        const response = await fetchMedia("http://127.0.0.1:18552/api/resources/" + ref.resourceId + "/file?direct=1", {
            redirect: "error", signal: AbortSignal.timeout(10000),
        });
        const mimeType = response.headers.get("content-type")?.split(";", 1)[0];
        if (!response.ok || !Object.hasOwn(formats, mimeType) || !response.body ||
                Number(response.headers.get("content-length")) > maxMediaBytes) {
            await response.body?.cancel().catch(() => {});
            return failed(`${label}目前不可读取、格式不支持，或超出 8 MiB 的读取限制。`);
        }
        const chunks = [];
        let length = 0;
        for await (const chunk of response.body) {
            length += chunk.length;
            if (length > maxMediaBytes) return failed(`${label}超出 8 MiB 的读取限制。`);
            chunks.push(chunk);
        }
        const bytes = Buffer.concat(chunks);
        if (!formats[mimeType](bytes)) return failed(`返回文件与声明的${label}类型不匹配。`);
        return { content: [
            { type, data: bytes.toString("base64"), mimeType },
            { type: "text", text: JSON.stringify({ nodeId, resourceId: ref.resourceId, mimeType, bytes: length }) },
        ] };
    } catch {
        return failed(`未取得可用于检查的${label}，请回读当前画布的节点和资源状态。`);
    }
}

export function viewFilmImage({ nodeId, call, fetchImage = fetch }) {
    return viewFilmMedia({ nodeId, call, fetchMedia: fetchImage, type: "image", formats: imageFormats, label: "原图" });
}

export function viewFilmAudio({ nodeId, call, fetchAudio = fetch }) {
    return viewFilmMedia({ nodeId, call, fetchMedia: fetchAudio, type: "audio", formats: audioFormats, label: "音轨" });
}
