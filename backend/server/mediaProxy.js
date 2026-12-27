const { Readable } = require("stream");
const isDevelopment = process.env.NODE_ENV !== "production";
const UPSTREAM_TIMEOUT_MS = 30_000;

function validateTargetUrl(rawUrl) {
    if (typeof rawUrl !== "string" || rawUrl.length > 4096) {
        throw new Error("Invalid media URL");
    }

    let target;
    try {
        target = new URL(rawUrl);
    } catch {
        throw new Error("Invalid media URL");
    }

    if (!["http:", "https:"].includes(target.protocol) || target.username || target.password) {
        throw new Error("Only public HTTP(S) media URLs are supported");
    }

    const hostname = target.hostname.toLowerCase();
    if (
        hostname === "localhost" ||
        hostname === "0.0.0.0" ||
        hostname === "::1" ||
        hostname.endsWith(".localhost") ||
        hostname.endsWith(".local") ||
        /^(10\.|127\.|169\.254\.|192\.168\.|172\.(1[6-9]|2\d|3[0-1])\.)/.test(hostname)
    ) {
        throw new Error("Private media hosts are not allowed");
    }

    const allowedHosts = (process.env.MEDIA_PROXY_ALLOWED_HOSTS || "")
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);
    if (allowedHosts.length > 0 && !allowedHosts.some((host) => hostname === host || hostname.endsWith(`.${host}`))) {
        throw new Error("Media host is not allowed");
    }

    return target.toString();
}

function logDevelopment(message) {
    if (isDevelopment) {
        console.log(message);
    }
}

function encodeHeaders(headers) {
    return Buffer.from(JSON.stringify(headers || {})).toString("base64url");
}

function decodeHeaders(headersParam) {
    if (!headersParam) return {};

    try {
        return JSON.parse(Buffer.from(headersParam, "base64url").toString("utf8"));
    } catch {
        return {};
    }
}

function buildMediaProxyUrl(url, headers) {
    const params = new URLSearchParams({
        url,
        headers: encodeHeaders(headers),
    });

    return `/api/media-proxy?${params.toString()}`;
}

function getForwardHeaders(reqHeaders, extraHeaders) {
    const headers = {
        ...extraHeaders,
    };

    if (reqHeaders.range) {
        headers.range = reqHeaders.range;
    }

    return headers;
}

function rewritePlaylist(text, finalUrl, headers) {
    return text
        .split("\n")
        .map((line) => {
            const trimmed = line.trim();
            if (!trimmed) {
                return line;
            }

            const rewriteUri = (url) => buildMediaProxyUrl(new URL(url, finalUrl).toString(), headers);

            if (trimmed.startsWith("#")) {
                return line.replace(/URI="([^"]+)"/g, (_, uri) => `URI="${rewriteUri(uri)}"`);
            }

            return rewriteUri(trimmed);
        })
        .join("\n");
}

function setMediaCorsHeaders(res) {
    res.setHeader("Access-Control-Allow-Origin", "*");
    res.setHeader("Access-Control-Allow-Methods", "GET,HEAD,OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type,Authorization,Range");
    res.setHeader(
        "Access-Control-Expose-Headers",
        "Accept-Ranges,Content-Length,Content-Range,Content-Type",
    );
}

async function proxyMedia(req, res) {
    let targetUrl;
    try {
        targetUrl = validateTargetUrl(req.query.url);
    } catch (error) {
        res.status(400).json({ error: error.message });
        return;
    }

    if (!targetUrl) {
        res.status(400).json({ error: "Missing url parameter" });
        return;
    }

    const upstreamHeaders = decodeHeaders(req.query.headers);
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
    let response;
    try {
        response = await fetch(targetUrl, {
            method: req.method,
            headers: getForwardHeaders(req.headers, upstreamHeaders),
            redirect: "follow",
            signal: controller.signal,
        });
    } finally {
        clearTimeout(timeoutId);
    }

    // Redirects are followed by fetch, so validate the final destination too.
    try {
        validateTargetUrl(response.url);
    } catch (error) {
        res.status(502).json({ error: error.message });
        return;
    }

    const contentType = response.headers.get("content-type") || "";
    const isPlaylist =
        contentType.includes("application/vnd.apple.mpegurl") ||
        contentType.includes("application/x-mpegurl") ||
        targetUrl.includes(".m3u8");

    if (response.ok) {
        logDevelopment(
            `[PROXY] Found upstream ${isPlaylist ? "playlist" : "media"}: ${response.status} ${response.url}`,
        );
    } else {
        logDevelopment(`[PROXY] Upstream returned ${response.status}: ${response.url}`);
    }

    setMediaCorsHeaders(res);
    res.status(response.status);

    if (isPlaylist) {
        if (req.method === "HEAD") {
            res.end();
            return;
        }
        const playlistText = await response.text();
        const rewrittenPlaylist = rewritePlaylist(playlistText, response.url, upstreamHeaders);

        res.setHeader("Content-Type", "application/vnd.apple.mpegurl");
        res.send(rewrittenPlaylist);
        return;
    }

    const passthroughHeaders = [
        "content-type",
        "content-length",
        "content-range",
        "accept-ranges",
        "cache-control",
        "etag",
        "last-modified",
    ];

    passthroughHeaders.forEach((headerName) => {
        const headerValue = response.headers.get(headerName);
        if (headerValue) {
            res.setHeader(headerName, headerValue);
        }
    });

    if (req.method === "HEAD") {
        res.end();
        return;
    }

    if (!response.body) {
        res.end();
        return;
    }

    Readable.fromWeb(response.body).pipe(res);
}

module.exports = {
    buildMediaProxyUrl,
    proxyMedia,
    rewritePlaylist,
    validateTargetUrl,
};
