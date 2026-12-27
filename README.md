# Dert

Dert is a movie and TV browsing app at [watch.dertjustwhy.ca](https://watch.dertjustwhy.ca). It pulls catalog data from TMDB, keeps watch history and your list on your device, and plays titles through third-party embed providers.

## Features

- Hero carousel with muted trailer previews
- Top 10 Today, trending, popular, genre, and curated rows
- Movies and TV tabs with cleaner catalog filtering
- Search with suggestions and genre exploration
- Continue Watching, My List, ratings, and taste-based recommendations
- Detail pages with seasons, episodes, cast, trailers, and similar titles
- Multiple player choices, including Ani.pm for anime, with automatic fallback and retry status
- Local progress, sync codes, and migration from the old site
- Desktop and mobile layouts with reduced-motion support

## Tests

```bash
npm test
```

## Configuration

Production serverless functions use these environment variables on Vercel:

| Variable | Purpose |
| --- | --- |
| `TMDB_API_KEY` | Required by `/api/tmdb` |
| `UPSTASH_REDIS_REST_URL` | Sync storage; optional Redis rate limiting for `/api/tmdb` |
| `UPSTASH_REDIS_REST_TOKEN` | Auth token for the Upstash Redis instance |

Without Upstash, `/api/tmdb` falls back to in-memory rate limiting, while sync and migration endpoints stay unavailable.

## Project layout

- `index.html`, `theme.css`, `style.css` — app shell, design tokens, and styles
- `core.js` — state, storage, TMDB API, and anime matching
- `ui.js`, `script.js` — rendering, routing, player, and UI handlers
- `sync-data.js` — sync payload validation and merge logic
- `api/` — TMDB proxy and sync endpoints
- `migrate-receiver.html`, `migrate-receiver.js` — old-site migration receiver
- `*.test.js` — Node test suite

## Stack

Vanilla HTML, CSS, and JavaScript on the frontend. TMDB proxy and sync endpoints run as serverless functions, with optional Redis-backed rate limiting. No framework and no build step.

## Credits

Catalog data and images from TMDB. Playback embeds provided by VidLink, Vidy, MPlayer, VidSrc, and Ani.pm.

## Notes

Dert does not host any media files. All playback happens through third-party embed providers. Dert is a personal project and is not affiliated with TMDB or any listed provider.

Released under the MIT License.

First released February 22, 2026.
