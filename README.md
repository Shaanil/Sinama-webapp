# Sinama

Sinama is a React movie/TV discovery frontend backed by a small Express API.

## Local development

1. Copy `.env.example` to the relevant frontend/backend environment files and add a TMDB key.
2. Install dependencies with `npm run install-all`.
3. Run both services with `npm run dev`.

The frontend runs on port 3000 and proxies `/api` requests to the backend on port 5001.

## Production checks

Run `npm run check` before deploying. This validates backend syntax and creates the optimized frontend bundle.

Set `NODE_ENV=production`, `CORS_ORIGIN` to the exact frontend origin, and a valid `PORT` on the backend. The backend exposes `/health` for readiness checks.

The media proxy accepts only HTTP(S) URLs, rejects private network targets, follows redirects safely, and can be restricted further with `MEDIA_PROXY_ALLOWED_HOSTS`.
