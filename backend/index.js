const express = require("express");
const cors = require("cors");
const scrapeHandler = require("./api/scrape");
const mediaProxyHandler = require("./api/media-proxy");

const app = express();
const isDevelopment = process.env.NODE_ENV !== "production";

app.disable("x-powered-by");
app.set("trust proxy", 1);

const corsOptions = {
    origin: (origin, callback) => {
        const configuredOrigins = (process.env.CORS_ORIGIN || "")
            .split(",")
            .map((value) => value.trim())
            .filter(Boolean);

        if (!origin || isDevelopment || configuredOrigins.includes(origin)) {
            callback(null, true);
            return;
        }

        callback(new Error("Origin is not allowed by CORS"));
    },
    methods: ["GET", "HEAD", "POST", "OPTIONS"],
    allowedHeaders: ["Content-Type", "Authorization", "Range"],
    exposedHeaders: [
        "Accept-Ranges",
        "Content-Length",
        "Content-Range",
        "Content-Type",
    ],
    credentials: false,
    optionsSuccessStatus: 204,
};

// Standard middleware
app.use(cors(corsOptions));
app.options("*", cors(corsOptions));
app.use(express.json({ limit: "100kb" }));
app.use((req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
});

if (isDevelopment) {
    app.use((req, res, next) => {
        const startedAt = process.hrtime.bigint();
        const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
        const userIdentifier = ip === "::1" || ip === "127.0.0.1" ? "Localhost" : ip;
        
        const displayUrl = req.originalUrl || req.url;
        const isMediaProxy = displayUrl.includes("media-proxy");

        // Quiet Mode: Don't log repetitive media segments to keep the console clean
        if (!isMediaProxy) {
            console.log(`[${userIdentifier}] -> ${req.method} ${displayUrl}`);
        }
        
        res.on("finish", () => {
            const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
            const isSuccess = res.statusCode === 200 || res.statusCode === 206;

            if (!isMediaProxy || !isSuccess) {
                console.log(
                    `[${userIdentifier}] <- ${req.method} ${res.statusCode} (${durationMs.toFixed(1)}ms)`,
                );
            }
        });

        next();
    });
}

// Forward requests mapped identical to Vercel routing
app.get("/health", (req, res) => {
    res.json({ status: "ok" });
});

app.get("/api/ping", (req, res) => {
    console.log("👋 [Backend] Received ping - Server is awake and ready!");
    res.json({ status: "ok", message: "Sinama Backend is alive" });
});

app.get("/api/scrape", scrapeHandler);
app.get("/api/media-proxy", mediaProxyHandler);
app.head("/api/media-proxy", mediaProxyHandler);

app.use("/api", (req, res) => {
    res.status(404).json({ error: "API route not found" });
});

app.use((error, req, res, next) => {
    if (res.headersSent) {
        next(error);
        return;
    }

    if (error.message === "Origin is not allowed by CORS") {
        res.status(403).json({ error: "Origin is not allowed" });
        return;
    }

    console.error("[Backend] Unhandled error", error);
    res.status(500).json({ error: "Internal server error" });
});

const parsedPort = Number(process.env.PORT || 5001);
const PORT = Number.isInteger(parsedPort) && parsedPort > 0 && parsedPort < 65536 ? parsedPort : 5001;

const server = app.listen(PORT, () => {
    console.log(`🚀 [Backend] Express server autonomously running on port ${PORT}`);
    console.log(`🔗 [API] Mapped route http://localhost:${PORT}/api/scrape to scraper function`);
});

function shutdown(signal) {
    console.log(`[Backend] ${signal} received, shutting down`);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(1), 10_000).unref();
}

process.once("SIGTERM", () => shutdown("SIGTERM"));
process.once("SIGINT", () => shutdown("SIGINT"));

module.exports = app;
