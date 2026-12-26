import { createHash } from "node:crypto";

const TMDB_ORIGIN = "https://api.themoviedb.org";
const TMDB_BASE = "/3";
const RATE_LIMIT = 240;
const RATE_WINDOW_SECONDS = 60;
const RATE_LIMIT_LUA =
  "local n = redis.call('INCR', KEYS[1]) " +
  "if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end " +
  "return n";

const ENDPOINT_PATTERNS = [
  /^\/trending\/all\/(?:day|week)$/,
  /^\/movie\/(?:popular|now_playing|top_rated|upcoming)$/,
  /^\/tv\/(?:popular|on_the_air|top_rated|airing_today)$/,
  /^\/movie\/\d{1,10}$/,
  /^\/tv\/\d{1,10}$/,
  /^\/(?:movie|tv)\/\d{1,10}\/(?:credits|videos|recommendations|similar)$/,
  /^\/tv\/\d{1,10}\/season\/\d{1,4}$/,
  /^\/genre\/(?:movie|tv)\/list$/,
  /^\/discover\/(?:movie|tv)$/,
  /^\/search\/(?:multi|movie|tv)$/,
];

const APPEND_OPTIONS = new Set([
  "images",
  "release_dates",
  "content_ratings",
  "videos",
]);
const SORT_OPTIONS = new Set([
  "popularity.desc",
  "vote_average.desc",
  "primary_release_date.desc",
  "first_air_date.desc",
  "revenue.desc",
]);
const PARAM_VALIDATORS = {
  append_to_response(value) {
    const parts = value.split(",");
    return (
      parts.length > 0 &&
      parts.length <= APPEND_OPTIONS.size &&
      parts.every((part) => APPEND_OPTIONS.has(part))
    );
  },
  include_image_language(value) {
    const parts = value.split(",");
    return (
      parts.length > 0 &&
      parts.length <= 6 &&
      parts.every((part) => part === "null" || /^[a-z]{2}$/.test(part))
    );
  },
  query(value) {
    return (
      value.trim().length > 0 &&
      value.length <= 200 &&
      !/[\u0000-\u001f\u007f]/.test(value)
    );
  },
  page(value) {
    if (!/^\d{1,3}$/.test(value)) return false;
    const page = Number(value);
    return page >= 1 && page <= 500;
  },
  with_genres(value) {
    return /^\d{1,6}(?:,\d{1,6}){0,4}$/.test(value);
  },
  without_genres(value) {
    return /^\d{1,6}(?:,\d{1,6}){0,9}$/.test(value);
  },
  with_original_language(value) {
    return /^[a-z]{2}$/.test(value);
  },
  sort_by(value) {
    return SORT_OPTIONS.has(value);
  },
  "vote_count.gte"(value) {
    return /^\d{1,6}$/.test(value);
  },
};

const memoryBuckets = new Map();

function clientAddress(req) {
  const headers = req.headers || {};
  const forwarded = headers["x-forwarded-for"];
  const forwardedAddresses = Array.isArray(forwarded)
    ? forwarded
    : typeof forwarded === "string"
      ? forwarded.split(",")
      : [];
  if (forwardedAddresses.length > 0) {
    const address = String(forwardedAddresses[0] || "").trim();
    if (address) return address;
  }
  const realIp = headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) return realIp.trim();
  return (req.socket && req.socket.remoteAddress) || "unknown";
}

function addressHash(req) {
  const address = clientAddress(req);
  return createHash("sha256").update(address).digest("hex").slice(0, 32);
}

function checkMemoryLimit(hash, now = Date.now()) {
  if (memoryBuckets.size > 5000) {
    for (const [key, bucket] of memoryBuckets) {
      if (bucket.resetAt <= now) memoryBuckets.delete(key);
    }
    if (memoryBuckets.size > 5000) memoryBuckets.clear();
  }
  let bucket = memoryBuckets.get(hash);
  if (!bucket || bucket.resetAt <= now) {
    bucket = { count: 0, resetAt: now + RATE_WINDOW_SECONDS * 1000 };
    memoryBuckets.set(hash, bucket);
  }
  bucket.count++;
  return bucket.count <= RATE_LIMIT;
}

async function checkRateLimit(req) {
  const hash = addressHash(req);
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return checkMemoryLimit(hash);

  try {
    const r = await fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        "EVAL",
        RATE_LIMIT_LUA,
        "1",
        `tmdb:rate:${hash}`,
        String(RATE_WINDOW_SECONDS),
      ]),
    });
    if (!r.ok) throw new Error(`Redis request failed (${r.status})`);
    const result = await r.json();
    if (result.error) throw new Error("Redis command failed");
    const count = Number(result.result);
    if (!Number.isSafeInteger(count)) {
      throw new Error("Invalid rate limit state");
    }
    return count <= RATE_LIMIT;
  } catch (err) {
    console.error("TMDB rate limit fallback:", err.message || err);
    return checkMemoryLimit(hash);
  }
}

function validateEndpoint(ep) {
  if (typeof ep !== "string" || !ep || ep.length > 400) return null;
  const queryIndex = ep.indexOf("?");
  const path = queryIndex === -1 ? ep : ep.slice(0, queryIndex);
  const embeddedQuery = queryIndex === -1 ? "" : ep.slice(queryIndex + 1);
  if (!ENDPOINT_PATTERNS.some((pattern) => pattern.test(path))) return null;
  return { path, embeddedQuery };
}

function collectParams(embeddedQuery, extraParams) {
  const params = new Map();
  const add = (key, value) => {
    if (params.size >= 12) return false;
    if (typeof key !== "string" || typeof value !== "string") return false;
    if (!Object.prototype.hasOwnProperty.call(PARAM_VALIDATORS, key)) {
      return false;
    }
    if (params.has(key)) return false;
    if (!PARAM_VALIDATORS[key](value)) return false;
    params.set(key, value);
    return true;
  };

  if (embeddedQuery) {
    for (const [key, value] of new URLSearchParams(embeddedQuery)) {
      if (!add(key, value)) return null;
    }
  }
  for (const [key, value] of Object.entries(extraParams)) {
    if (!add(key, value)) return null;
  }
  return params;
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "GET") {
    return res.status(405).json({ error: "Method not allowed" });
  }

  const apiKey = process.env.TMDB_API_KEY;
  if (!apiKey) {
    return res.status(500).json({ error: "TMDB_API_KEY not configured" });
  }

  if (!(await checkRateLimit(req))) {
    return res.status(429).json({
      error: "Too many requests. Try again shortly.",
    });
  }

  const query = req.query && typeof req.query === "object" ? req.query : {};
  const { ep, ...extraParams } = query;
  if (typeof ep !== "string" || !ep) {
    return res.status(400).json({ error: 'Missing "ep" query parameter' });
  }

  const endpoint = validateEndpoint(ep);
  if (!endpoint) {
    return res.status(403).json({ error: "Endpoint not allowed" });
  }
  const params = collectParams(endpoint.embeddedQuery, extraParams);
  if (!params) {
    return res.status(400).json({ error: "Invalid query parameter" });
  }

  try {
    const url = new URL(`${TMDB_BASE}${endpoint.path}`, TMDB_ORIGIN);
    url.searchParams.set("api_key", apiKey);
    url.searchParams.set("language", "en-US");
    params.forEach((value, key) => url.searchParams.set(key, value));

    const tmdbRes = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    let data;
    try {
      data = await tmdbRes.json();
    } catch (_) {
      return res.status(502).json({ error: "Invalid response from TMDB" });
    }

    if (tmdbRes.ok) {
      res.setHeader("Cache-Control", "s-maxage=600, stale-while-revalidate=3600");
    } else {
      res.setHeader("Cache-Control", "no-store");
    }
    return res.status(tmdbRes.status).json(data);
  } catch (err) {
    console.error("TMDB proxy error:", err);
    return res.status(502).json({ error: "Failed to fetch from TMDB" });
  }
}
