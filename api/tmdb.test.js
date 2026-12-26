import assert from "node:assert/strict";
import { afterEach, beforeEach, test } from "node:test";
import tmdbHandler from "./tmdb.js";

const originalFetch = globalThis.fetch;
const originalEnv = {
  key: process.env.TMDB_API_KEY,
  url: process.env.UPSTASH_REDIS_REST_URL,
  token: process.env.UPSTASH_REDIS_REST_TOKEN,
};
let calls;
let tmdbResponse;

function makeResponse() {
  return {
    headers: {},
    statusCode: 200,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
    setHeader(name, value) {
      this.headers[name] = value;
    },
  };
}

function makeRequest(query, ip = "203.0.113.20", extra = {}) {
  return {
    method: "GET",
    headers: { "x-forwarded-for": ip },
    query,
    ...extra,
  };
}

beforeEach(() => {
  process.env.TMDB_API_KEY = "test-key";
  delete process.env.UPSTASH_REDIS_REST_URL;
  delete process.env.UPSTASH_REDIS_REST_TOKEN;
  calls = [];
  tmdbResponse = {
    ok: true,
    status: 200,
    json: async () => ({ results: [] }),
  };
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return tmdbResponse;
  };
});

afterEach(() => {
  globalThis.fetch = originalFetch;
  if (originalEnv.key === undefined) delete process.env.TMDB_API_KEY;
  else process.env.TMDB_API_KEY = originalEnv.key;
  if (originalEnv.url === undefined)
    delete process.env.UPSTASH_REDIS_REST_URL;
  else process.env.UPSTASH_REDIS_REST_URL = originalEnv.url;
  if (originalEnv.token === undefined)
    delete process.env.UPSTASH_REDIS_REST_TOKEN;
  else process.env.UPSTASH_REDIS_REST_TOKEN = originalEnv.token;
});

test("proxies allowed endpoints with validated query parameters", async () => {
  const discover = makeResponse();
  await tmdbHandler(
    makeRequest({
      ep: "/discover/movie?with_genres=28&sort_by=popularity.desc&vote_count.gte=100&page=2",
    }),
    discover,
  );
  assert.equal(discover.statusCode, 200);
  assert.equal(calls.length, 1);
  const discoverUrl = new URL(calls[0].url);
  assert.equal(discoverUrl.origin, "https://api.themoviedb.org");
  assert.equal(discoverUrl.pathname, "/3/discover/movie");
  assert.equal(discoverUrl.searchParams.get("api_key"), "test-key");
  assert.equal(discoverUrl.searchParams.get("language"), "en-US");
  assert.equal(discoverUrl.searchParams.get("with_genres"), "28");
  assert.equal(discoverUrl.searchParams.get("sort_by"), "popularity.desc");
  assert.equal(discoverUrl.searchParams.get("vote_count.gte"), "100");
  assert.equal(discoverUrl.searchParams.get("page"), "2");
  assert.equal(calls[0].options.redirect, "error");

  const detail = makeResponse();
  await tmdbHandler(
    makeRequest(
      {
        ep: "/movie/550",
        append_to_response: "images,release_dates,content_ratings,videos",
        include_image_language: "en,null",
      },
      "203.0.113.21",
    ),
    detail,
  );
  assert.equal(detail.statusCode, 200);
  const detailUrl = new URL(calls[1].url);
  assert.equal(detailUrl.pathname, "/3/movie/550");
  assert.equal(
    detailUrl.searchParams.get("append_to_response"),
    "images,release_dates,content_ratings,videos",
  );
  assert.equal(detailUrl.searchParams.get("include_image_language"), "en,null");

  const popularTv = makeResponse();
  await tmdbHandler(
    makeRequest(
      {
        ep: "/discover/tv?sort_by=popularity.desc&vote_count.gte=500&without_genres=10763,10764,10766,10767",
      },
      "203.0.113.22",
    ),
    popularTv,
  );
  assert.equal(popularTv.statusCode, 200);
  const popularTvUrl = new URL(calls[2].url);
  assert.equal(popularTvUrl.pathname, "/3/discover/tv");
  assert.equal(popularTvUrl.searchParams.get("vote_count.gte"), "500");
  assert.equal(
    popularTvUrl.searchParams.get("without_genres"),
    "10763,10764,10766,10767",
  );
});

test("allows the exact endpoints the app calls", async () => {
  const endpoints = [
    "/trending/all/week",
    "/movie/popular",
    "/tv/on_the_air",
    "/genre/movie/list",
    "/search/multi",
    "/tv/1399/season/1",
    "/tv/1399/recommendations",
  ];
  for (const [index, ep] of endpoints.entries()) {
    const res = makeResponse();
    await tmdbHandler(
      makeRequest({ ep, ...(ep === "/search/multi" ? { query: "dune" } : {}) }, `203.0.113.${30 + index}`),
      res,
    );
    assert.equal(res.statusCode, 200, ep);
  }
});

test("rejects path traversal, unknown endpoints, and injected parameters", async () => {
  const cases = [
    { ep: "/movie/../configuration" },
    { ep: "/movie/550/../../configuration" },
    { ep: "/configuration" },
    { ep: "/movie/550?api_key=attacker" },
    { ep: "/movie/550", append_to_response: "images,credits" },
    { ep: "/movie/550", api_key: "attacker" },
    { ep: "/search/multi", query: "x".repeat(201) },
    { ep: "/movie/550", page: "9999" },
    { ep: "/discover/tv?without_genres=10763,abc" },
    { ep: ["/movie/550"] },
    { ep: "/movie/abc" },
    { ep: "/tv/1399/season/1/extra" },
  ];
  for (const [index, query] of cases.entries()) {
    const res = makeResponse();
    await tmdbHandler(
      makeRequest(query, `203.0.113.${60 + index}`),
      res,
    );
    assert.ok(
      res.statusCode === 400 || res.statusCode === 403,
      `expected rejection for ${JSON.stringify(query)}, got ${res.statusCode}`,
    );
  }
  assert.equal(calls.length, 0);
});

test("rate limits TMDB proxy requests per client", async () => {
  const ip = "198.51.100.77";
  let res;
  for (let i = 0; i < 240; i++) {
    res = makeResponse();
    await tmdbHandler(makeRequest({ ep: "/movie/550" }, ip), res);
    assert.equal(res.statusCode, 200);
  }
  res = makeResponse();
  await tmdbHandler(makeRequest({ ep: "/movie/550" }, ip), res);
  assert.equal(res.statusCode, 429);
  assert.equal(res.headers["Cache-Control"], "no-store");

  const other = makeResponse();
  await tmdbHandler(makeRequest({ ep: "/movie/550" }, "198.51.100.78"), other);
  assert.equal(other.statusCode, 200);
});

test("uses the atomic Redis limiter when Upstash is configured", async () => {
  process.env.UPSTASH_REDIS_REST_URL = "https://redis.example.test";
  process.env.UPSTASH_REDIS_REST_TOKEN = "test-token";
  let redisCount = 240;
  globalThis.fetch = async (url, options) => {
    if (String(url) === "https://redis.example.test") {
      const command = JSON.parse(options.body);
      assert.equal(command[0], "EVAL");
      assert.match(command[3], /^tmdb:rate:[a-f0-9]{32}$/);
      redisCount++;
      return {
        ok: true,
        status: 200,
        json: async () => ({ result: redisCount }),
      };
    }
    calls.push({ url: String(url), options });
    return tmdbResponse;
  };

  const allowed = makeResponse();
  await tmdbHandler(makeRequest({ ep: "/movie/550" }), allowed);
  assert.equal(allowed.statusCode, 429);
  assert.equal(calls.length, 0);
});
