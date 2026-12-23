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
  location: { hostname: "example.com", protocol: "https:" },
  localStorage,
};
vm.runInNewContext(
  `${source}\nglobalThis.releaseChecks = { isReleased, isUnreleased, playbackStatus, isPlaybackBlocked, unavailableMessage, saveProgress, getProgress, playerState, PROVIDERS, pickTrailer, genreTargets };`,
  context,
);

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
  assert.doesNotMatch(PROVIDERS.vidsrc.buildUrl(options), /(?:t|startAt|progress)=/);
});
