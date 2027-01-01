const API_KEY = process.env.REACT_APP_TMDB_KEY;
const BASE_URL = "https://api.themoviedb.org/3";
const IMAGE_BASE_URL = "https://image.tmdb.org/t/p";
const FALLBACK_IMAGE = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 400 600'%3E%3Crect width='400' height='600' fill='%23222222'/%3E%3Ctext x='50%25' y='50%25' dominant-baseline='middle' text-anchor='middle' fill='%23999' font-family='Arial,sans-serif' font-size='28'%3ENo Image%3C/text%3E%3C/svg%3E";
const REQUEST_TIMEOUT_MS = 15_000;
const CACHE_KEY_PREFIX = "sinama:tmdb:v1:";
const inFlightRequests = new Map();

function getCacheTtl(endpoint) {
    if (endpoint.startsWith("/search/")) return 5 * 60 * 1000;
    if (endpoint.startsWith("/trending/")) return 15 * 60 * 1000;
    if (endpoint.includes("/videos")) return 24 * 60 * 60 * 1000;
    if (endpoint.includes("/season/")) return 12 * 60 * 60 * 1000;
    if (endpoint.endsWith("/credits") || endpoint.endsWith("/recommendations")) return 6 * 60 * 60 * 1000;
    if (["/movie/popular", "/movie/top_rated", "/movie/upcoming", "/tv/popular", "/tv/top_rated", "/tv/on_the_air"].includes(endpoint)) {
        return 30 * 60 * 1000;
    }
    return 6 * 60 * 60 * 1000;
}

function getCacheKey(endpoint, params) {
    return `${CACHE_KEY_PREFIX}${endpoint}:${JSON.stringify(params)}`;
}

function getCachedResponse(cacheKey, ttl) {
    if (typeof window === "undefined") return null;

    try {
        const cached = window.sessionStorage.getItem(cacheKey);
        if (!cached) return null;

        const parsed = JSON.parse(cached);
        if (!parsed.timestamp || Date.now() - parsed.timestamp >= ttl) {
            window.sessionStorage.removeItem(cacheKey);
            return null;
        }

        return parsed.data;
    } catch {
        return null;
    }
}

function setCachedResponse(cacheKey, data) {
    if (typeof window === "undefined") return;

    try {
        window.sessionStorage.setItem(cacheKey, JSON.stringify({ data, timestamp: Date.now() }));
    } catch {
        // Storage can be unavailable or full; the network response still works.
    }
}

function buildTmdbUrl(endpoint, params = {}) {
    const normalizedEndpoint = endpoint.startsWith("/") ? endpoint : `/${endpoint}`;
    const url = new URL(`${BASE_URL}${normalizedEndpoint}`);

    if (!API_KEY) {
        throw new Error("Missing REACT_APP_TMDB_KEY");
    }

    url.searchParams.set("api_key", API_KEY);

    Object.entries(params).forEach(([key, value]) => {
        if (value === undefined || value === null || value === "") {
            return;
        }
        url.searchParams.set(key, String(value));
    });

    return url.toString();
}

export async function fetchTmdb(endpoint, params = {}) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

    try {
        const res = await fetch(buildTmdbUrl(endpoint, params), { signal: controller.signal });
        if (!res.ok) {
            throw new Error(`TMDB API Error: ${res.status}`);
        }
        return res.json();
    } catch (error) {
        if (error.name === "AbortError") {
            throw new Error("TMDB request timed out");
        }
        throw error;
    } finally {
        clearTimeout(timeoutId);
    }
}

async function fetchCachedTmdb(endpoint, params = {}) {
    const cacheKey = getCacheKey(endpoint, params);
    const cachedResponse = getCachedResponse(cacheKey, getCacheTtl(endpoint));
    if (cachedResponse) {
        return cachedResponse;
    }

    const requestKey = cacheKey;
    if (inFlightRequests.has(requestKey)) {
        return inFlightRequests.get(requestKey);
    }

    const request = (async () => {
        try {
            const data = await fetchTmdb(endpoint, params);
            setCachedResponse(cacheKey, data);
            return data;
        } finally {
            inFlightRequests.delete(requestKey);
        }
    })();

    inFlightRequests.set(requestKey, request);
    return request;
}

export async function fetchMovies(endpoint, params = {}) {
    try {
        return await fetchCachedTmdb(endpoint, params);
    } catch (error) {
        console.error("Failed to fetch TMDB data:", error);
        return { results: [], cast: [], crew: [], genres: [], seasons: [], episodes: [] };
    }
}

export async function searchMedia(query) {
    if (!query.trim()) return [];

    const data = await fetchCachedTmdb("/search/multi", { query });
    return (data.results || []).filter(
        (item) => item.media_type === "movie" || item.media_type === "tv" || item.media_type === "person",
    );
}

export function getImage(path, size = "w500") {
    if (!path) return FALLBACK_IMAGE;
    return `${IMAGE_BASE_URL}/${size}${path}`;
}
