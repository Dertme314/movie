import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("./core.js", import.meta.url), "utf8");
const storage = new Map();
const localStorage = {
  getItem(key) {
    return storage.has(key) ? storage.get(key) : null;
  },
  setItem(key, value) {
    storage.set(key, String(value));
  },
  removeItem(key) {
    storage.delete(key);
  },
  key(index) {
    return [...storage.keys()][index] || null;
  },
  get length() {
    return storage.size;
  },
};
const context = {
  location: { hostname: "localhost", protocol: "http:" },
  localStorage,
  sessionStorage: {
    getItem() {
      return null;
    },
    setItem() {},
    removeItem() {},
  },
  fetch: async () => {
    throw new Error("offline");
  },
};
vm.runInNewContext(
  `${source}\nglobalThis.releaseChecks = { ROWS, isReleased, isUnreleased, playbackStatus, isPlaybackBlocked, unavailableMessage, saveProgress, getProgress, playerState, PROVIDERS, pickTrailer, genreTargets, nextProviderOrder, providerAcceptsOrigin, pickRuntime, buildVidSrcProgressPayload, isAnimeItem, scoreAnipmCandidate, anipmMatchesSeason, buildAnipmTarget, resolveAnimePlayerSource, resolvePlayerSource, resolveAnipmTarget, mapAnipmEpisodeToTmdb, trendingCountsByType, fetchTrendingCandidateData };`,
  context,
);

test("popular TV row excludes daily news, reality, soaps, and talk shows", () => {
  const { ROWS } = context.releaseChecks;
  const row = ROWS.find((entry) => entry.id === "popular-t");

  assert.ok(row);
  assert.match(row.endpoint, /^\/discover\/tv\?/);
  assert.match(row.endpoint, /vote_count\.gte=500/);
  assert.doesNotMatch(row.endpoint, /first_air_date\.gte/);
  assert.match(
    row.endpoint,
    /without_genres=10763,10764,10766,10767/,
  );
  assert.equal(row.randomPage, false);
});

test("anime TV row sits above documentaries and excludes Western animation", () => {
  const { ROWS } = context.releaseChecks;
  const animeIndex = ROWS.findIndex((entry) => entry.id === "anime-tv");
  const docsIndex = ROWS.findIndex((entry) => entry.id === "docs");
  const row = ROWS[animeIndex];

  assert.ok(animeIndex >= 0);
  assert.ok(docsIndex >= 0);
  assert.ok(animeIndex < docsIndex);
  assert.match(row.endpoint, /^\/discover\/tv\?/);
  assert.match(row.endpoint, /with_genres=16/);
  assert.match(row.endpoint, /with_original_language=ja/);
  assert.match(row.endpoint, /sort_by=popularity\.desc/);
  assert.equal(row.mediaType, "tv");
  assert.equal(row.randomPage, false);
});

test("selects official YouTube trailers before other videos", () => {
  const { pickTrailer } = context.releaseChecks;

  assert.equal(
    pickTrailer({
      videos: {
        results: [
          { site: "YouTube", type: "Trailer", key: "unofficial" },
          { site: "YouTube", type: "Trailer", official: true, key: "official" },
          { site: "Vimeo", type: "Trailer", official: true, key: "other-site" },
        ],
      },
    }),
    "official",
  );
});

test("selects trailers from a standalone videos response", () => {
  const { pickTrailer } = context.releaseChecks;

  assert.equal(
    pickTrailer({
      results: [
        { site: "YouTube", type: "Teaser", key: "teaser" },
        { site: "YouTube", type: "Trailer", key: "trailer" },
      ],
    }),
    "trailer",
  );
});

test("a past release date overrides an unreleased TMDB status", () => {
  const item = {
    releaseStatus: "Rumored",
    releaseDate: "2010-01-01",
  };

  assert.equal(context.releaseChecks.isReleased(item), true);
  assert.equal(context.releaseChecks.isUnreleased(item), false);
});

test("a future release date still takes precedence over a released status", () => {
  const item = {
    releaseStatus: "Released",
    releaseDate: "2999-01-01",
  };

  assert.equal(context.releaseChecks.isReleased(item), false);
  assert.equal(context.releaseChecks.isUnreleased(item), true);
});

test("theatrical-only movies can be attempted with a warning", () => {
  const item = {
    type: "movie",
    releaseStatus: "Released",
    releaseDate: "2026-01-01",
    releaseInfo: {
      hasHomeRelease: false,
      premiereOnly: false,
      recentTheatrical: true,
    },
  };

  assert.equal(context.releaseChecks.playbackStatus(item), "theatrical");
  assert.equal(context.releaseChecks.isPlaybackBlocked(item), false);
  assert.match(context.releaseChecks.unavailableMessage(item), /streaming may not work/);
});

test("unreleased movies remain blocked", () => {
  const item = {
    type: "movie",
    releaseStatus: "Released",
    releaseDate: "2999-01-01",
  };

  assert.equal(context.releaseChecks.isPlaybackBlocked(item), true);
});

test("saving a new TV episode does not reuse the previous episode progress", () => {
  const { getProgress, saveProgress, playerState } = context.releaseChecks;
  storage.clear();
  playerState.current = null;
  saveProgress({
    id: "show-1",
    mediaType: "tv",
    season: 1,
    episode: 1,
    currentTime: 120,
    duration: 1200,
    progress: 10,
  });
  saveProgress({
    id: "show-1",
    mediaType: "tv",
    season: 1,
    episode: 2,
    currentTime: 30,
    duration: 1200,
    progress: 2.5,
  });

  assert.equal(getProgress("show-1", "tv", 1, 1).currentTime, 120);
  assert.equal(getProgress("show-1", "tv", 1, 2).currentTime, 30);
});

test("genre ids resolve to the movie and TV endpoint equivalents", () => {
  const { genreTargets } = context.releaseChecks;
  const pairs = (id) => {
    const t = genreTargets(id);
    return `${t.movieId}/${t.tvId}`;
  };
  assert.equal(pairs(28), "28/10759");
  assert.equal(pairs("10759"), "28/10759");
  assert.equal(pairs(878), "878/10765");
  assert.equal(pairs(12), "12/10759");
  assert.equal(pairs(27), "27/null");
  assert.equal(pairs(10764), "null/10764");
});

test("near-zero player updates do not overwrite a deep resume point", () => {
  const { getProgress, saveProgress, playerState } = context.releaseChecks;
  storage.clear();
  playerState.current = null;
  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 2700,
    duration: 3600,
    progress: 75,
  });
  playerState.current = {
    id: "movie-1",
    type: "movie",
    expectedResume: 2700,
    userSeeked: false,
  };

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 4,
    duration: 3600,
    progress: 0.1,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 2700);

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 12,
    duration: 3600,
    progress: 0.33,
    isExplicitSeek: true,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 12);

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 0,
    duration: 3600,
    progress: 0,
    isExplicitSeek: true,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 0);
});

test("older provider cache cannot overwrite newer resume progress", () => {
  const { getProgress, saveProgress, playerState } = context.releaseChecks;
  storage.clear();
  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 4093,
    duration: 7200,
    progress: 56.8,
  });
  playerState.current = {
    id: "movie-1",
    type: "movie",
    expectedResume: 4093,
    userSeeked: false,
  };

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 776,
    duration: 7200,
    progress: 10.8,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 4093);

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 4080,
    duration: 7200,
    progress: 56.7,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 4080);

  saveProgress({
    id: "movie-1",
    mediaType: "movie",
    currentTime: 776,
    duration: 7200,
    progress: 10.8,
    isExplicitSeek: true,
  });
  assert.equal(getProgress("movie-1", "movie").currentTime, 776);
});

test("provider resume URLs use their documented query parameter", () => {
  const { PROVIDERS } = context.releaseChecks;
  const options = {
    type: "movie",
    id: "123",
    season: 1,
    episode: 1,
    progress: 120,
    color: "e50914",
  };

  assert.match(PROVIDERS.vidlink.buildUrl(options), /startAt=120/);
  assert.match(PROVIDERS.vidy.buildUrl(options), /progress=120/);
  assert.match(PROVIDERS.mplayer.buildUrl(options), /startAt=120/);
  assert.doesNotMatch(PROVIDERS.vidsrc.buildUrl(options), /(?:t|startAt|progress)=/);
  // VidSrc ignores query timestamps and resumes through the MEDIA_DATA bridge.
  assert.match(PROVIDERS.vidsrc.buildUrl(options), /pausescreen=false/);
  assert.equal(PROVIDERS.vidsrc.resumeViaMessage, true);
});


test("mplayer embed URLs use the documented host, path and parameters", () => {
  const { PROVIDERS } = context.releaseChecks;

  assert.equal(
    PROVIDERS.mplayer.buildUrl({ type: "movie", id: 68721, progress: 0 }),
    "https://mplayer.moviepluto.cc/embed/movie/68721?autoplay=1",
  );
  assert.equal(
    PROVIDERS.mplayer.buildUrl({
      type: "tv",
      id: 1399,
      season: 1,
      episode: 2,
      progress: 120,
    }),
    "https://mplayer.moviepluto.cc/embed/tv/1399/1/2?autoplay=1&autonext=1&startAt=120",
  );
  assert.equal(PROVIDERS.mplayer.reportsPlayback, true);
});

test("VidSrc resume payload matches its localStorage progress schema", () => {
  const { buildVidSrcProgressPayload } = context.releaseChecks;

  const movie = buildVidSrcProgressPayload({
    id: 550,
    type: "movie",
    title: "Fight Club",
    currentTime: 600,
    duration: 8348,
  });
  assert.equal(movie.id, "550");
  assert.equal(movie.type, "movie");
  assert.equal(movie.progress.watched, 600);
  assert.equal(movie.progress.duration, 8348);

  const fresh = buildVidSrcProgressPayload({
    id: "550",
    type: "movie",
    title: "Fight Club",
    currentTime: 0,
    duration: 0,
  });
  assert.equal(fresh.progress.watched, 0);
  assert.equal(fresh.progress.duration, 1);

  const episode = buildVidSrcProgressPayload({
    id: "1396",
    type: "tv",
    title: "Breaking Bad",
    season: 2,
    episode: 3,
    currentTime: 1200,
    duration: 0,
  });
  assert.equal(episode.type, "tv");
  assert.equal(episode.last_season_watched, 2);
  assert.equal(episode.last_episode_watched, 3);
  const saved = episode.show_progress.s2e3;
  assert.equal(saved.season, 2);
  assert.equal(saved.episode, 3);
  assert.equal(saved.progress.watched, 1200);
  assert.ok(saved.progress.duration > 1200);
});

test("runtime metadata is normalized for movie and TV details", () => {
  const { pickRuntime } = context.releaseChecks;

  assert.equal(pickRuntime({ runtime: 152 }, "movie"), 152);
  assert.equal(pickRuntime({ episode_run_time: [47] }, "tv"), 47);
  assert.equal(pickRuntime({ episode_run_time: [] }, "tv"), null);
});

test("fallback order tries the selected provider first and ends with VidSrc", () => {
  const next = (start, tried, options) =>
    Array.from(context.releaseChecks.nextProviderOrder(start, tried, options));

  assert.deepEqual(next("vidy", []), ["vidy", "vidlink", "vidsrc", "mplayer"]);
  // The current provider is excluded once it has failed, so the queue starts
  // with the next untried provider and leaves MPlayer last.
  assert.deepEqual(next("vidy", ["vidy"]), ["vidlink", "vidsrc", "mplayer"]);
  assert.deepEqual(next("vidlink", ["vidlink"]), ["vidy", "vidsrc", "mplayer"]);
  assert.deepEqual(next("vidlink", ["vidlink", "vidy"]), ["vidsrc", "mplayer"]);
  assert.deepEqual(next("vidsrc", ["vidsrc", "vidy", "vidlink"]), ["mplayer"]);
  assert.deepEqual(
    next("vidsrc", ["vidsrc", "vidy", "vidlink", "mplayer"]),
    [],
  );
  // An unknown saved source cannot smuggle a bogus provider into the queue.
  assert.deepEqual(next("unknown", []), ["vidy", "vidlink", "vidsrc", "mplayer"]);
  // Non-anime titles never include Ani.pm in the fallback queue.
  assert.deepEqual(next("vidy", ["vidy"]), ["vidlink", "vidsrc", "mplayer"]);
  // Anime tries Ani.pm first, then the standard providers with Vidy next.
  assert.deepEqual(next("anipm", [], { isAnime: true }), [
    "anipm",
    "vidy",
    "vidlink",
    "vidsrc",
    "mplayer",
  ]);
  assert.deepEqual(next("anipm", ["anipm"], { isAnime: true }), [
    "vidy",
    "vidlink",
    "vidsrc",
    "mplayer",
  ]);
  assert.deepEqual(next("vidlink", ["vidlink"], { isAnime: true }), [
    "anipm",
    "vidy",
    "vidsrc",
    "mplayer",
  ]);
  assert.deepEqual(next("vidy", ["vidy"], { isAnime: true }), [
    "anipm",
    "vidlink",
    "vidsrc",
    "mplayer",
  ]);
});

test("provider origins are checked against the mounted provider", () => {
  const { PROVIDERS, providerAcceptsOrigin } = context.releaseChecks;

  assert.equal(PROVIDERS.vidsrc.reportsPlayback, false);
  assert.equal(PROVIDERS.vidlink.reportsPlayback, true);
  assert.equal(PROVIDERS.vidy.reportsPlayback, true);
  assert.equal(
    providerAcceptsOrigin("vidlink", "https://vidlink.pro"),
    true,
  );
  assert.equal(providerAcceptsOrigin("vidlink", "https://vidy.st"), false);
  assert.equal(providerAcceptsOrigin("missing", "https://vidlink.pro"), false);
  assert.equal(PROVIDERS.anipm.origins.includes("https://ani.pm"), true);
  assert.equal(providerAcceptsOrigin("anipm", "https://ani.pm"), true);
  assert.equal(providerAcceptsOrigin("anipm", "https://vidlink.pro"), false);
  assert.equal(
    providerAcceptsOrigin("mplayer", "https://mplayer.moviepluto.cc"),
    true,
  );
  assert.equal(providerAcceptsOrigin("mplayer", "https://vidlink.pro"), false);
});

test("detects anime as Japanese animation only", () => {
  const { isAnimeItem } = context.releaseChecks;

  assert.equal(isAnimeItem({ genreIds: [16, 10759], originalLanguage: "ja" }), true);
  assert.equal(isAnimeItem({ genre_ids: [16], original_language: "ja" }), true);
  // Western animation and Japanese live-action must stay off Ani.pm.
  assert.equal(isAnimeItem({ genreIds: [16], originalLanguage: "en" }), false);
  assert.equal(isAnimeItem({ genreIds: [18], originalLanguage: "ja" }), false);
  assert.equal(isAnimeItem({ genreIds: [16] }), false);
  assert.equal(isAnimeItem(null), false);
});

test("Ani.pm embed URLs use the documented host, path and parameters", () => {
  const { PROVIDERS } = context.releaseChecks;
  const target = { anilistId: 154587, malId: 52991, episodeOffset: 0, lang: "sub" };

  assert.equal(PROVIDERS.anipm.animeOnly, true);
  assert.match(PROVIDERS.anipm.allow, /autoplay/);
  assert.match(PROVIDERS.anipm.allow, /screen-wake-lock/);
  assert.equal(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: target,
      episode: 1,
      progress: 0,
      color: "e50914",
    }),
    "https://ani.pm/embed/ani/154587/1/sub?autoplay=1&autonext=1&episodes=1&color=e50914",
  );
  assert.match(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: target,
      episode: 4,
      progress: 132.9,
      color: "e50914",
    }),
    /^https:\/\/ani\.pm\/embed\/ani\/154587\/4\/sub\?autoplay=1&autonext=1&episodes=1&color=e50914&start=132$/,
  );
  // A positive offset skips earlier seasons of a multi-season AniList entry.
  assert.match(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: { ...target, episodeOffset: 25 },
      episode: 2,
      progress: 0,
      color: "e50914",
    }),
    /\/embed\/ani\/154587\/27\/sub\?/,
  );
  // A negative offset selects a later split-cour entry inside one season.
  assert.match(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: { ...target, episodeOffset: -16 },
      episode: 17,
      progress: 0,
      color: "e50914",
    }),
    /\/embed\/ani\/154587\/1\/sub\?/,
  );
  // The mapped episode never drops below 1.
  assert.match(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: { ...target, episodeOffset: -16 },
      episode: 3,
      progress: 0,
      color: "e50914",
    }),
    /\/embed\/ani\/154587\/1\/sub\?/,
  );
  // MAL ids work when AniList has no match.
  assert.match(
    PROVIDERS.anipm.buildUrl({
      anipmTarget: { anilistId: null, malId: 21, episodeOffset: 0, lang: "sub" },
      episode: 1,
      progress: 0,
      color: "e50914",
    }),
    /^https:\/\/ani\.pm\/embed\/mal\/21\/1\/sub\?/,
  );
  assert.equal(
    PROVIDERS.anipm.buildUrl({ episode: 1, color: "e50914" }),
    "",
  );
});

test("anime scores candidates and maps seasons to Ani.pm titles", () => {
  const { scoreAnipmCandidate, anipmMatchesSeason, buildAnipmTarget } =
    context.releaseChecks;
  const frieren = {
    anilistId: 154587,
    malId: 52991,
    title: "Frieren: Beyond Journey’s End",
    nativeTitle: "葬送のフリーレン",
    format: "TV",
    year: 2023,
    episodes: { total: 28, sub: 28, dub: 28 },
  };
  const season2 = {
    anilistId: 182255,
    title: "Frieren: Beyond Journey's End Season 2",
    format: "TV",
    year: 2026,
    episodes: { total: 10 },
  };
  const ctx = {
    title: "Frieren: Beyond Journey’s End",
    type: "tv",
    season: 1,
    year: 2023,
    episodeCount: 28,
  };

  assert.ok(scoreAnipmCandidate(frieren, ctx) >= 95);
  // A TV entry must never be picked for a movie and the reverse.
  assert.equal(scoreAnipmCandidate(frieren, { ...ctx, type: "movie" }), -Infinity);
  // A movie with a similar title stays below the 95-point confidence bar.
  assert.ok(
    scoreAnipmCandidate({ ...season2, format: "MOVIE", year: 2026 }, { ...ctx, type: "movie" }) < 95,
  );
  assert.equal(
    anipmMatchesSeason(season2, {
      ...ctx,
      season: 2,
      title: "Frieren: Beyond Journey’s End",
      seasonName: "Season 2",
    }),
    true,
  );
  assert.equal(anipmMatchesSeason(frieren, { ...ctx, season: 2 }), false);
  const target = buildAnipmTarget(frieren, 0);
  assert.equal(target.anilistId, 154587);
  assert.equal(target.malId, 52991);
  assert.equal(target.totalEpisodes, 28);
  assert.equal(target.lang, "sub");
  assert.equal(buildAnipmTarget({ title: "No ids" }), null);
});

test("resolves TMDB anime to Ani.pm ids, seasons and episode offsets", async () => {
  const { resolveAnipmTarget, PROVIDERS } = context.releaseChecks;
  const frierenS1 = {
    anilistId: 154587,
    malId: 52991,
    title: "Frieren: Beyond Journey’s End",
    nativeTitle: "葬送のフリーレン",
    format: "TV",
    year: 2023,
    episodes: { total: 28, sub: 28, dub: 28 },
  };
  const frierenS2 = {
    anilistId: 182255,
    malId: 59978,
    title: "Frieren: Beyond Journey's End Season 2",
    nativeTitle: "葬送のフリーレン 第2期",
    format: "TV",
    year: 2026,
    episodes: { total: 10, sub: 10, dub: 10 },
  };
  const aot = {
    anilistId: 16498,
    malId: 16498,
    title: "Attack on Titan",
    nativeTitle: "進撃の巨人",
    format: "TV",
    year: 2013,
    episodes: { total: 37 },
  };
  const realFetch = context.fetch;
  context.fetch = async (url) => {
    const u = String(url);
    if (u.includes("ani.pm/api/partner/v1/titles")) {
      const q = new URL(u).searchParams.get("q").toLowerCase();
      let data = [];
      if (q.includes("frieren")) data = [frierenS1, frierenS2];
      else if (q.includes("attack on titan")) data = [aot];
      return { ok: true, status: 200, json: async () => ({ data }) };
    }
    if (u.includes("/tv/209867")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          seasons: [
            { season_number: 1, name: "Season 1", episode_count: 28, air_date: "2023-09-29" },
            { season_number: 2, name: "Season 2", episode_count: 10, air_date: "2026-01-16" },
          ],
        }),
      };
    }
    if (u.includes("/tv/111")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          seasons: [
            { season_number: 1, name: "Season 1", episode_count: 25, air_date: "2013-04-07" },
            { season_number: 2, name: "Season 2", episode_count: 12, air_date: "2017-04-01" },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  try {
    const frierenItem = {
      id: "209867",
      type: "tv",
      title: "Frieren: Beyond Journey’s End",
      year: "2023",
      date: "2023-09-29",
      genreIds: [16, 10759],
      originalLanguage: "ja",
    };
    storage.clear();
    const s1 = await resolveAnipmTarget(frierenItem, 1, 1);
    assert.equal(s1.anilistId, 154587);
    assert.equal(s1.episodeOffset, 0);
    assert.match(
      PROVIDERS.anipm.buildUrl({ anipmTarget: s1, episode: 1, progress: 0, color: "e50914" }),
      /^https:\/\/ani\.pm\/embed\/ani\/154587\/1\/sub\?/,
    );

    const s2 = await resolveAnipmTarget(frierenItem, 2, 1);
    assert.equal(s2.anilistId, 182255);
    assert.equal(s2.episodeOffset, 0);
    assert.match(
      PROVIDERS.anipm.buildUrl({ anipmTarget: s2, episode: 1, progress: 0, color: "e50914" }),
      /^https:\/\/ani\.pm\/embed\/ani\/182255\/1\/sub\?/,
    );

    // One AniList entry covers two TMDB seasons: season 2 episode 1 is
    // Ani.pm episode 26.
    storage.clear();
    const aot2 = await resolveAnipmTarget(
      {
        id: "111",
        type: "tv",
        title: "Attack on Titan",
        year: "2013",
        date: "2013-04-07",
        genreIds: [16, 10759],
        originalLanguage: "ja",
      },
      2,
      1,
    );
    assert.equal(aot2.anilistId, 16498);
    assert.equal(aot2.episodeOffset, 25);
    assert.match(
      PROVIDERS.anipm.buildUrl({ anipmTarget: aot2, episode: 1, progress: 0, color: "e50914" }),
      /^https:\/\/ani\.pm\/embed\/ani\/16498\/26\/sub\?/,
    );

    // A non-anime title never calls Ani.pm.
    let fetchCalls = 0;
    context.fetch = async () => {
      fetchCalls++;
      throw new Error("unexpected fetch");
    };
    const notAnime = await resolveAnipmTarget({
      id: "5",
      type: "tv",
      title: "Some Drama",
      genreIds: [18],
      originalLanguage: "ja",
    });
    assert.equal(notAnime, null);
    assert.equal(fetchCalls, 0);

    // An unmapped anime returns null instead of guessing.
    context.fetch = realFetch;
    context.fetch = async (url) => {
      if (String(url).includes("ani.pm/api/partner/v1/titles")) {
        return { ok: true, status: 200, json: async () => ({ data: [] }) };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    };
    storage.clear();
    const missing = await resolveAnipmTarget(
      { ...frierenItem, id: "999", title: "Definitely Not On Ani.pm" },
      1,
      1,
    );
    assert.equal(missing, null);
  } finally {
    context.fetch = realFetch;
    storage.clear();
  }
});


test("maps real multi-season anime fixtures to the correct season and rejects OVAs", async () => {
  const { resolveAnipmTarget, PROVIDERS, mapAnipmEpisodeToTmdb } =
    context.releaseChecks;
  const mk = (anilistId, format, year, total, title, extra = {}) => ({
    anilistId,
    malId: anilistId,
    format,
    year,
    episodes: { total },
    title,
    ...extra,
  });
  const fixtures = {
    "attack on titan": [
      mk(16498, "TV", 2013, 25, "Attack on Titan"),
      mk(20958, "TV", 2017, 12, "Attack on Titan Season 2"),
      mk(99147, "TV", 2018, 12, "Attack on Titan Season 3"),
      mk(104578, "TV", 2019, 10, "Attack on Titan Season 3 Part 2"),
      mk(110277, "TV", 2021, 16, "Attack on Titan: Final Season, Part 1"),
      mk(131681, "TV", 2022, 12, "Attack on Titan: Final Season, Part 2"),
      mk(146984, "TV", 2023, 2, "Attack on Titan: The Final Season Part 3"),
      mk(18397, "OVA", 2013, 3, "Attack on Titan OVA"),
      mk(162314, "SPECIAL", 2023, 1, "Attack on Titan Final Season THE FINAL CHAPTERS Special 2"),
      mk(21281, "TV", 2015, 12, "Attack on Titan: Junior High"),
    ],
    "my hero academia": [
      mk(21459, "TV", 2016, 13, "My Hero Academia"),
      mk(21856, "TV", 2017, 25, "My Hero Academia Season 2"),
      mk(100166, "TV", 2018, 25, "My Hero Academia Season 3"),
      mk(104276, "TV", 2019, 25, "My Hero Academia Season 4"),
      mk(117193, "TV", 2021, 25, "My Hero Academia 5th Season"),
      mk(139630, "TV", 2022, 25, "My Hero Academia Season 6"),
      mk(163139, "TV", 2024, 21, "My Hero Academia Season 7"),
      mk(185736, "TV", 2025, 13, "My Hero Academia: Vigilantes"),
      mk(182896, "TV", 2025, 11, "My Hero Academia Final Season"),
      mk(195322, "TV", 2026, 13, "My Hero Academia: Vigilantes Season 2"),
      mk(900035262, "SPECIAL", 2017, 1, "My Hero Academia Season 2: Hero Notebook"),
    ],
    "re:zero": [
      mk(21355, "TV", 2016, 25, "Re:ZERO -Starting Life in Another World-"),
      mk(108632, "TV", 2020, 13, "Re:ZERO -Starting Life in Another World- Season 2"),
      mk(119661, "TV", 2021, 12, "Re:ZERO -Starting Life in Another World- Season 2 Part 2"),
      mk(163134, "TV", 2024, 16, "Re:ZERO -Starting Life in Another World- Season 3"),
      mk(100049, "OVA", 2018, 2, "Re:ZERO -Starting Life in Another World- OVAs"),
      mk(21780, "SPECIAL", 2016, 11, "Re:ZERO ~Starting Break Time From Zero~"),
    ],
    "mushoku tensei": [
      mk(108465, "TV", 2021, 11, "Mushoku Tensei: Jobless Reincarnation"),
      mk(127720, "TV", 2021, 12, "Mushoku Tensei: Jobless Reincarnation Part 2"),
      mk(146065, "TV", 2023, 12, "Mushoku Tensei: Jobless Reincarnation Season 2"),
      mk(166873, "TV", 2024, 12, "Mushoku Tensei: Jobless Reincarnation Season 2 Part 2"),
      mk(178789, "TV", 2026, 14, "Mushoku Tensei: Jobless Reincarnation Season 3"),
    ],
    "demon slayer": [
      mk(101922, "TV", 2019, 26, "Demon Slayer: Kimetsu no Yaiba"),
      mk(142329, "TV", 2021, 11, "Demon Slayer: Entertainment District Arc"),
      mk(129874, "TV", 2021, 7, "The Demon Slayer: Kimetsu no Yaiba Mugen Train Arc TV"),
      mk(145139, "TV", 2023, 11, "Demon Slayer: Kimetsu no Yaiba Swordsmith Village Arc"),
      mk(166240, "TV", 2024, 8, "Demon Slayer: Kimetsu no Yaiba Hashira Training Arc"),
      mk(112151, "Movie", 2020, 1, "Demon Slayer -Kimetsu no Yaiba- The Movie: Mugen Train"),
      mk(800006470, "Special", 2023, 1, "Demon Slayer: Kimetsu no Yaiba – To the Swordsmith Village"),
      mk(129627, "ONA", 2021, 4, "Kimetsu Academy: Valentine Edition"),
    ],
  };
  const shows = {
    1429: {
      title: "Attack on Titan",
      year: "2013",
      seasons: [
        { season_number: 1, name: "Season 1", episode_count: 25, air_date: "2013-04-07" },
        { season_number: 2, name: "Season 2", episode_count: 12, air_date: "2017-04-01" },
        { season_number: 3, name: "Season 3", episode_count: 22, air_date: "2018-07-23" },
        { season_number: 4, name: "The Final Season", episode_count: 28, air_date: "2020-12-07" },
      ],
    },
    65930: {
      title: "My Hero Academia",
      year: "2016",
      seasons: [
        { season_number: 3, name: "Season 3", episode_count: 25, air_date: "2018-04-07" },
        { season_number: 4, name: "Season 4", episode_count: 25, air_date: "2019-10-12" },
        { season_number: 5, name: "Season 5", episode_count: 25, air_date: "2021-03-27" },
        { season_number: 6, name: "Season 6", episode_count: 25, air_date: "2022-10-01" },
        { season_number: 7, name: "Season 7", episode_count: 21, air_date: "2024-05-04" },
        { season_number: 8, name: "FINAL SEASON", episode_count: 11, air_date: "2025-10-04" },
      ],
    },
    65942: {
      title: "Re:ZERO -Starting Life in Another World-",
      year: "2016",
      seasons: [
        { season_number: 1, name: "Season 1", episode_count: 25, air_date: "2016-04-04" },
        { season_number: 2, name: "Season 2", episode_count: 25, air_date: "2020-07-08" },
        { season_number: 3, name: "Season 3", episode_count: 16, air_date: "2024-10-02" },
      ],
    },
    94664: {
      title: "Mushoku Tensei: Jobless Reincarnation",
      year: "2021",
      seasons: [
        { season_number: 1, name: "Season 1", episode_count: 23, air_date: "2021-01-11" },
        { season_number: 2, name: "Season 2", episode_count: 24, air_date: "2023-07-10" },
        { season_number: 3, name: "Season 3", episode_count: 14, air_date: "2026-07-03" },
      ],
    },
    85937: {
      title: "Demon Slayer: Kimetsu no Yaiba",
      year: "2019",
      seasons: [
        { season_number: 1, name: "Unwavering Resolve Arc", episode_count: 26, air_date: "2019-04-06" },
        { season_number: 2, name: "Mugen Train Arc", episode_count: 7, air_date: "2021-10-10" },
        { season_number: 3, name: "Entertainment District Arc", episode_count: 11, air_date: "2021-12-05" },
        { season_number: 4, name: "Swordsmith Village Arc", episode_count: 11, air_date: "2023-04-09" },
        { season_number: 5, name: "Hashira Training Arc", episode_count: 8, air_date: "2024-05-12" },
      ],
    },
  };
  const realFetch = context.fetch;
  context.fetch = async (url) => {
    const u = String(url);
    if (u.includes("ani.pm/api/partner/v1/titles")) {
      const q = new URL(u).searchParams.get("q").toLowerCase();
      const key = Object.keys(fixtures).find((name) => q.includes(name));
      return { ok: true, status: 200, json: async () => ({ data: key ? fixtures[key] : [] }) };
    }
    const showId = Object.keys(shows).find((id) => u.includes(`/tv/${id}?`) || u.includes(`/tv/${id}&`) || u.endsWith(`/tv/${id}`));
    if (showId) {
      return { ok: true, status: 200, json: async () => ({ seasons: shows[showId].seasons }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };

  try {
    const item = (showId) => ({
      id: String(showId),
      type: "tv",
      title: shows[showId].title,
      year: shows[showId].year,
      genreIds: [16, 10759],
      originalLanguage: "ja",
    });
    const resolve = async (showId, season, episode) => {
      storage.clear();
      return resolveAnipmTarget(item(showId), season, episode);
    };
    const embed = (target, episode) =>
      PROVIDERS.anipm.buildUrl({ anipmTarget: target, episode, progress: 0, color: "e50914" });

    // Attack on Titan: every season-specific entry has its own season number,
    // and seasons 3 and 4 split across several Ani.pm entries.
    assert.equal((await resolve(1429, 2, 1)).anilistId, 20958);
    assert.equal((await resolve(1429, 3, 1)).anilistId, 99147);
    let t = await resolve(1429, 3, 13);
    assert.equal(t.anilistId, 104578);
    assert.match(embed(t, 13), /\/embed\/ani\/104578\/1\/sub\?/);
    t = await resolve(1429, 4, 1);
    assert.equal(t.anilistId, 110277);
    t = await resolve(1429, 3, 22);
    assert.equal(t.anilistId, 104578);
    assert.match(embed(t, 22), /\/embed\/ani\/104578\/10\/sub\?/);
    t = await resolve(1429, 4, 17);
    assert.equal(t.anilistId, 131681);
    assert.match(embed(t, 17), /\/embed\/ani\/131681\/1\/sub\?/);
    t = await resolve(1429, 4, 28);
    assert.equal(t.anilistId, 131681);
    assert.match(embed(t, 28), /\/embed\/ani\/131681\/12\/sub\?/);
    // An episode past the end of the TMDB season is rejected, not guessed.
    assert.equal(await resolve(1429, 2, 13), null);

    // My Hero Academia: season numbers (including "5th Season" and
    // "FINAL SEASON") must match exactly and spin-offs are rejected.
    assert.equal((await resolve(65930, 3, 1)).anilistId, 100166);
    assert.equal((await resolve(65930, 4, 1)).anilistId, 104276);
    assert.equal((await resolve(65930, 5, 1)).anilistId, 117193);
    assert.equal((await resolve(65930, 6, 1)).anilistId, 139630);
    assert.equal((await resolve(65930, 7, 1)).anilistId, 163139);
    assert.equal((await resolve(65930, 8, 1)).anilistId, 182896);

    // Re:ZERO: OVAs and specials never win a TV season.
    assert.equal((await resolve(65942, 2, 1)).anilistId, 108632);
    t = await resolve(65942, 2, 14);
    assert.equal(t.anilistId, 119661);
    assert.match(embed(t, 14), /\/embed\/ani\/119661\/1\/sub\?/);
    assert.equal((await resolve(65942, 3, 1)).anilistId, 163134);

    // Mushoku Tensei: the 2021 Part 2 is the second cour of TMDB season 1,
    // not season 2.
    assert.equal((await resolve(94664, 1, 1)).anilistId, 108465);
    t = await resolve(94664, 1, 12);
    assert.equal(t.anilistId, 127720);
    assert.match(embed(t, 12), /\/embed\/ani\/127720\/1\/sub\?/);
    assert.equal((await resolve(94664, 2, 1)).anilistId, 146065);
    t = await resolve(94664, 2, 13);
    assert.equal(t.anilistId, 166873);
    assert.match(embed(t, 13), /\/embed\/ani\/166873\/1\/sub\?/);
    assert.equal((await resolve(94664, 3, 1)).anilistId, 178789);

    // Demon Slayer: TMDB names seasons after arcs; the short show name and
    // the full name both work.
    assert.equal((await resolve(85937, 1, 1)).anilistId, 101922);
    assert.equal((await resolve(85937, 2, 1)).anilistId, 129874);
    assert.equal((await resolve(85937, 3, 1)).anilistId, 142329);
    assert.equal((await resolve(85937, 4, 1)).anilistId, 145139);
    assert.equal((await resolve(85937, 5, 1)).anilistId, 166240);

    // Auto-next maps Ani.pm numbers back to TMDB seasons and episodes.
    const mapped = (target, ep, season) => {
      const r = mapAnipmEpisodeToTmdb(target, ep, season);
      return r ? `${r.season}:${r.episode}` : null;
    };
    t = await resolve(1429, 3, 13);
    assert.equal(mapped(t, 1, 3), "3:13");
    assert.equal(mapped(t, 2, 3), "3:14");
    assert.equal(mapped(t, 11, 3), null);
    t = await resolve(85937, 3, 1);
    assert.equal(mapped(t, 2, 3), "3:2");
    assert.equal(mapped(t, 12, 3), null);
    t = await resolve(94664, 1, 12);
    assert.equal(mapped(t, 1, 1), "1:12");
    assert.equal(mapped(t, 12, 1), "1:23");
    assert.equal(mapped(t, 13, 1), null);
  } finally {
    context.fetch = realFetch;
    storage.clear();
  }
});


test("multi-season Ani.pm entries roll auto-next over to the next TMDB season", async () => {
  const { resolveAnipmTarget, mapAnipmEpisodeToTmdb } = context.releaseChecks;
  const realFetch = context.fetch;
  const aot = {
    anilistId: 16498,
    malId: 16498,
    format: "TV",
    year: 2013,
    episodes: { total: 37 },
    title: "Attack on Titan",
  };
  context.fetch = async (url) => {
    const u = String(url);
    if (u.includes("ani.pm/api/partner/v1/titles")) {
      return { ok: true, status: 200, json: async () => ({ data: [aot] }) };
    }
    if (u.includes("/tv/111")) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          seasons: [
            { season_number: 1, name: "Season 1", episode_count: 25, air_date: "2013-04-07" },
            { season_number: 2, name: "Season 2", episode_count: 12, air_date: "2017-04-01" },
          ],
        }),
      };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const item = {
    id: "111",
    type: "tv",
    title: "Attack on Titan",
    year: "2013",
    genreIds: [16, 10759],
    originalLanguage: "ja",
  };
  try {
    const mapped = (target, ep, season) => {
      const r = mapAnipmEpisodeToTmdb(target, ep, season);
      return r ? `${r.season}:${r.episode}` : null;
    };
    storage.clear();
    const s1 = await resolveAnipmTarget(item, 1, 1);
    assert.equal(s1.episodeOffset, 0);
    assert.equal(s1.spansSeasons, true);
    // Episode 26 of the single Ani.pm entry is TMDB season 2 episode 1.
    assert.equal(mapped(s1, 26, 1), "2:1");
    assert.equal(mapped(s1, 25, 1), "1:25");

    const s2 = await resolveAnipmTarget(item, 2, 1);
    assert.equal(s2.episodeOffset, 25);
    assert.equal(s2.spansSeasons, true);
    assert.equal(mapped(s2, 26, 2), "2:1");
    assert.equal(mapped(s2, 37, 2), "2:12");
    assert.equal(mapped(s2, 38, 2), null);
  } finally {
    context.fetch = realFetch;
    storage.clear();
  }
});


test("matches Ani.pm TV titles that carry a year suffix or release tag", async () => {
  const { resolveAnipmTarget, PROVIDERS } = context.releaseChecks;
  const realFetch = context.fetch;
  const tv = (anilistId, title, format, year, total) => ({
    anilistId,
    malId: anilistId,
    format,
    year,
    episodes: { total },
    title,
  });
  const catalogs = {
    doraemon: [
      tv(8687, "Doraemon (2005)", "TV", 2005, 368),
      tv(800006846, "Doraemon (US)", "TV", null, 52),
      tv(3727, "Doraemon Movie 01: Nobita's Dinosaur", "Movie", 1980, 1),
    ],
    "chibi maruko": [
      tv(3203, "Chibi Maruko-chan Movie", "Movie", 1990, 1),
      tv(951, "[RAW] Chibi Maruko-chan", "TV", 1990, 142),
    ],
  };
  const seasonLists = {
    65733: [
      { season_number: 0, name: "Specials", episode_count: 151, air_date: "2005-04-15" },
      { season_number: 1, name: "Season 1", episode_count: 1555, air_date: "2005-04-22" },
    ],
    57775: [
      { season_number: 0, name: "Specials", episode_count: 32, air_date: "1991-07-21" },
      { season_number: 1, name: "Season 1", episode_count: 142, air_date: "1990-01-07" },
      { season_number: 2, name: "Season 2", episode_count: 1562, air_date: "1995-01-08" },
    ],
  };
  context.fetch = async (url) => {
    const u = String(url);
    if (u.includes("ani.pm/api/partner/v1/titles")) {
      const q = new URL(u).searchParams.get("q").toLowerCase();
      const key = Object.keys(catalogs).find((name) => q.includes(name));
      return { ok: true, status: 200, json: async () => ({ data: key ? catalogs[key] : [] }) };
    }
    const match = u.match(/\/tv\/(\d+)/);
    if (match && seasonLists[match[1]]) {
      return { ok: true, status: 200, json: async () => ({ seasons: seasonLists[match[1]] }) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  };
  const anime = (id, title, year, date) => ({
    id,
    type: "tv",
    title,
    year,
    date,
    genreIds: [16],
    originalLanguage: "ja",
  });
  const embedUrl = (target) =>
    PROVIDERS.anipm.buildUrl({ anipmTarget: target, episode: 1, progress: 0, color: "e50914" });
  try {
    storage.clear();
    const doraemonItem = anime("65733", "Doraemon", "2005", "2005-04-22");
    const doraemon = await resolveAnipmTarget(doraemonItem, 1, 1);
    assert.equal(doraemon.anilistId, 8687);
    assert.equal(doraemon.episodeOffset, 0);
    assert.match(embedUrl(doraemon), /^https:\/\/ani\.pm\/embed\/ani\/8687\/1\/sub\?/);
    // Ani.pm has 368 episodes; later TMDB episodes must not guess.
    assert.equal(await resolveAnipmTarget(doraemonItem, 1, 369), null);

    const marukoItem = anime("57775", "Chibi Maruko-chan", "1990", "1990-01-07");
    const maruko = await resolveAnipmTarget(marukoItem, 1, 1);
    assert.equal(maruko.anilistId, 951);
    assert.equal(maruko.episodeOffset, 0);
    assert.match(embedUrl(maruko), /^https:\/\/ani\.pm\/embed\/ani\/951\/1\/sub\?/);
    const last = await resolveAnipmTarget(marukoItem, 1, 142);
    assert.equal(last.totalEpisodes, 142);
    assert.equal(await resolveAnipmTarget(marukoItem, 1, 143), null);
  } finally {
    context.fetch = realFetch;
    storage.clear();
  }
});


test("anime and regular titles keep separate provider choices", () => {
  const { resolveAnimePlayerSource, resolvePlayerSource } =
    context.releaseChecks;
  storage.clear();

  assert.equal(resolveAnimePlayerSource(), "anipm");

  localStorage.setItem("vk_player_anime", "vidy");
  assert.equal(resolveAnimePlayerSource(), "vidy");

  localStorage.setItem("vk_player_anime", "unknown");
  assert.equal(resolveAnimePlayerSource(), "anipm");

  // A stray Ani.pm value in the regular key moves to the anime key and the
  // regular default falls back to Vidy.
  storage.clear();
  localStorage.setItem("vk_player_default_vidlink_v1", "1");
  localStorage.setItem("vk_player", "anipm");
  assert.equal(resolvePlayerSource(), "vidy");
  assert.equal(localStorage.getItem("vk_player"), "vidy");
  assert.equal(localStorage.getItem("vk_player_anime"), "anipm");
});


test("regular titles default to Vidy and migrate untouched VidLink defaults", () => {
  const { resolvePlayerSource } = context.releaseChecks;

  // First boot picks Vidy.
  storage.clear();
  assert.equal(resolvePlayerSource(), "vidy");
  assert.equal(localStorage.getItem("vk_player"), "vidy");

  // Devices left on the old untouched VidLink default move to Vidy once.
  storage.clear();
  localStorage.setItem("vk_player_default_vidlink_v1", "1");
  localStorage.setItem("vk_player", "vidlink");
  assert.equal(resolvePlayerSource(), "vidy");
  assert.equal(localStorage.getItem("vk_player"), "vidy");

  // An explicit VidLink pick is kept.
  storage.clear();
  localStorage.setItem("vk_player_default_vidlink_v1", "1");
  localStorage.setItem("vk_player", "vidlink");
  localStorage.setItem("vk_player_explicit_v1", "1");
  assert.equal(resolvePlayerSource(), "vidlink");
  assert.equal(localStorage.getItem("vk_player"), "vidlink");

  // A provider saved after playback started is not reset on the next boot.
  storage.clear();
  localStorage.setItem("vk_player_default_vidlink_v1", "1");
  localStorage.setItem("vk_player_default_vidy_v1", "1");
  localStorage.setItem("vk_player", "vidlink");
  assert.equal(resolvePlayerSource(), "vidlink");
  assert.equal(localStorage.getItem("vk_player"), "vidlink");
});


test("Top 10 trending loads extra pages until both Movies and TV have enough candidates", async () => {
  const { fetchTrendingCandidateData, trendingCountsByType } =
    context.releaseChecks;
  const realFetch = context.fetch;
  const pages = {
    1: {
      movies: 16,
      tv: 4,
    },
    2: {
      movies: 13,
      tv: 7,
    },
    3: {
      movies: 5,
      tv: 15,
    },
  };
  const makePage = (page, { movies, tv }) => {
    const results = [];
    for (let i = 0; i < movies; i++) {
      results.push({ id: page * 1000 + i, media_type: "movie" });
    }
    for (let i = 0; i < tv; i++) {
      results.push({ id: page * 1000 + i, media_type: "tv" });
    }
    // An item repeated on a later page must not inflate the type counts.
    if (page > 1) results.push({ id: 1000, media_type: "movie" });
    results.push({ id: page * 9999, media_type: "person" });
    return { page, total_pages: 20, results };
  };
  const requested = [];
  context.fetch = async (url) => {
    const page = Number(new URL(url).searchParams.get("page") || 1);
    requested.push(page);
    return {
      ok: true,
      json: async () => makePage(page, pages[page] || { movies: 0, tv: 0 }),
    };
  };
  try {
    const data = await fetchTrendingCandidateData("/trending/all/week", 11);
    assert.deepEqual(requested, [1, 2, 3]);
    assert.equal(data.total_pages, 20);
    const counts = trendingCountsByType(data.results);
    assert.ok(counts.movie >= 11);
    assert.ok(counts.tv >= 11);
    const keys = data.results.map((item) => `${item.media_type}_${item.id}`);
    assert.equal(new Set(keys).size, keys.length);
    assert.equal(
      data.results.filter((item) => item.media_type === "person").length,
      0,
    );

    // Page 1 alone already has enough of both types, so later pages are skipped.
    requested.length = 0;
    pages[1] = { movies: 11, tv: 11 };
    const enough = await fetchTrendingCandidateData("/trending/all/week", 11);
    assert.deepEqual(requested, [1]);
    assert.equal(enough.results.length, 22);
  } finally {
    context.fetch = realFetch;
  }
});
