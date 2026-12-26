# Dert

Dert is a movie and TV browsing app at [watch.dertjustwhy.ca](https://watch.dertjustwhy.ca). It pulls catalog data from TMDB, keeps your watch history and list on your device, and plays titles through third-party embed providers.

## What it has

- Hero carousel with muted trailer previews
- Top 10 Today, trending, popular, genre, and curated rows
- Movies and TV tabs with cleaner catalog filtering
- Search with suggestions and genre exploration
- Continue Watching, My List, ratings, and taste-based recommendations
- Detail pages with seasons, episodes, cast, trailers, and similar titles
- Multiple player choices, including Ani.pm for anime, with automatic fallback and retry status
- Local progress, sync codes, and migration from the old site
- Desktop and mobile layouts with reduced-motion support

## Stack

Vanilla HTML, CSS, and JavaScript on the frontend. TMDB proxy and sync endpoints run as serverless functions, with optional Redis-backed rate limiting. No framework and no build step.

## Credits

Catalog data and images from TMDB. Playback embeds provided by VidLink, Vidy, VidSrc, and Ani.pm.

## Notes

Dert does not host any media files. All playback happens through third-party embed providers. Dert is a personal project and is not affiliated with TMDB or any listed provider.

Released under the MIT License.

First released February 22, 2026.
