# Dert Movie

## Local development

1. Copy `.env.example` to `.env`.
2. Set `TMDB_API_KEY` in `.env` to your TMDB API key.
3. Run `npm install`, then `npm run dev`.

The local Vercel development server runs the `/api/tmdb` function, which reads
the key from the server environment. The browser does not receive the key.
Do not commit `.env`.
