/* core.js - constants, state, storage, API + taste engine, sync validators */
const IMG = "https://image.tmdb.org/t/p";


const SITE_URL = (() => {
  try {
    return window.location.origin + window.location.pathname;
  } catch (_) {
    return "";
  }
})();

const SITE_LOGO = (() => {
  try {
    return new URL("favicon.png", window.location.href).href;
  } catch (_) {
    return "";
  }
})();


const VIDLINK_BASE = "https://vidlink.pro";

const VIDY_BASE = "https://vidy.st";

const VIDSRC_BASE = "https://vidsrc.ru";


const PROVIDERS = {
  vidlink: {
    label: "VidLink",
    buildUrl({ type, id, season, episode, progress, color }) {
      const c = color || "e50914";
      const resumeParam = progress > 5 ? `&startAt=${Math.floor(progress)}` : "";
      const common = `primaryColor=${c}&secondaryColor=121212&iconColor=${c}&icons=vid&title=false&poster=true&autoplay=true&nextbutton=true&player=jw${resumeParam}`;
      if (type === "tv") {
        return `${VIDLINK_BASE}/tv/${id}/${season}/${episode}?${common}`;
      }
      return `${VIDLINK_BASE}/movie/${id}?${common}`;
    },
  },
  vidy: {
    label: "Vidy",
    buildUrl({ type, id, season, episode, progress, color }) {
      const c = color || "e50914";
      const progressParam =
        progress > 5 ? `&progress=${Math.floor(progress)}` : "";
      if (type === "tv") {
        return `${VIDY_BASE}/tv/${id}/${season}/${episode}?color=${c}&autoplay=true&nextEpisode=true&episodeSelector=true&autoplayNextEpisode=true${progressParam}`;
      }
      return `${VIDY_BASE}/movie/${id}?color=${c}&autoplay=true${progressParam}`;
    },
  },
  vidsrc: {
    label: "VidSrc",
    buildUrl({ type, id, season, episode, color }) {
      const c = color || "e50914";
      const brand = SITE_URL
        ? `&backbutton=${encodeURIComponent(SITE_URL)}${SITE_LOGO ? `&logo=${encodeURIComponent(SITE_LOGO)}` : ""}`
        : "";
      if (type === "tv") {
        return `${VIDSRC_BASE}/tv/${id}/${season}/${episode}?autoplay=true&colour=${c}&autonextepisode=true${brand}`;
      }
      return `${VIDSRC_BASE}/movie/${id}?autoplay=true&colour=${c}${brand}`;
    },
  },
};

// Storage can throw SecurityError (blocked cookies) or QuotaExceededError
// (full/private-mode storage). Keep every localStorage touch behind helpers.

function safeStorageGet(key) {
  try {
    return localStorage.getItem(key);
  } catch (_) {
    return null;
  }
}


function safeStorageSet(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (_) {}
}


function safeStorageRemove(key) {
  try {
    localStorage.removeItem(key);
  } catch (_) {}
}


function safeStorageKeys() {
  try {
    return Object.keys(localStorage);
  } catch (_) {
    try {
      const keys = [];
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key) keys.push(key);
      }
      return keys;
    } catch (_) {
      return [];
    }
  }
}

// Every list-shaped storage value goes through one hardened reader so a
// corrupt/partial write can never throw during render.

function readJsonArray(key) {
  try {
    const parsed = JSON.parse(safeStorageGet(key) || "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    safeStorageRemove(key);
    return [];
  }
}


const playerState = {
  source: null,
  ignoreMessages: false,
  current: null,
  isOpen: false,
  tipTimer: null,
  mountTimer: null,
};


function resolvePlayerSource() {
  const migrated = safeStorageGet("vk_player_default_vidlink_v1");
  if (!migrated) {
    safeStorageSet("vk_player_default_vidlink_v1", "1");
    safeStorageSet("vk_player", "vidlink");
    return "vidlink";
  }
  const stored = safeStorageGet("vk_player");
  if (stored && PROVIDERS[stored]) return stored;
  safeStorageSet("vk_player", "vidlink");
  return "vidlink";
}

playerState.source = resolvePlayerSource();


function providerLabel() {
  return (PROVIDERS[playerState.source] || PROVIDERS.vidlink || PROVIDERS.vidy).label;
}
// pls dont steal my api key, i worked hard for it technically this was supposed to be delete a while ago but i still need it for testing so i guess ill leave it here for now

const IS_LOCAL =
  location.hostname === "localhost" ||
  location.hostname === "127.0.0.1" ||
  location.protocol === "file:";

const API_KEY = IS_LOCAL ? "85134f05e0f15fe779e23cd56c1a08d5" : null;

const BASE = IS_LOCAL ? "https://api.themoviedb.org/3" : "";


const HTML_ESCAPES = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};


function escapeHtml(str) {
  if (!str) return "";
  return String(str).replace(/[&<>"']/g, (ch) => HTML_ESCAPES[ch]);
}


const ROWS = [
  {
    id: "trending",
    title: "Trending Now",
    endpoint: "/trending/all/week",
    mediaType: "all",
    badge: "top10",
  },
  {
    id: "popular-m",
    title: "Popular on Dert",
    endpoint: "/movie/popular",
    mediaType: "movie",
  },
  {
    id: "now-play",
    title: "Now Playing in Theaters",
    endpoint: "/movie/now_playing",
    mediaType: "movie",
    badge: "new",
  },
  {
    id: "top-m",
    title: "Top Rated Movies",
    endpoint: "/movie/top_rated",
    mediaType: "movie",
  },
  {
    id: "upcoming",
    title: "Upcoming Movies",
    endpoint: "/movie/upcoming",
    mediaType: "movie",
    badge: "new",
  },
  {
    id: "popular-t",
    title: "Popular TV Shows",
    endpoint: "/tv/popular",
    mediaType: "tv",
  },
  {
    id: "top-t",
    title: "Top Rated TV Shows",
    endpoint: "/tv/top_rated",
    mediaType: "tv",
  },
  {
    id: "airing",
    title: "Currently Airing",
    endpoint: "/tv/on_the_air",
    mediaType: "tv",
    badge: "new",
  },
  {
    id: "action",
    title: "Action & Adventure",
    endpoint:
      "/discover/movie?with_genres=28&sort_by=popularity.desc&vote_count.gte=100",
    mediaType: "movie",
  },
  {
    id: "comedy",
    title: "Comedies",
    endpoint:
      "/discover/movie?with_genres=35&sort_by=popularity.desc&vote_count.gte=100",
    mediaType: "movie",
  },
  {
    id: "horror",
    title: "Horror",
    endpoint:
      "/discover/movie?with_genres=27&sort_by=popularity.desc&vote_count.gte=50",
    mediaType: "movie",
  },
  {
    id: "scifi",
    title: "Sci-Fi",
    endpoint:
      "/discover/movie?with_genres=878&sort_by=popularity.desc&vote_count.gte=100",
    mediaType: "movie",
  },
  {
    id: "romance",
    title: "Romantic Movies",
    endpoint:
      "/discover/movie?with_genres=10749&sort_by=popularity.desc&vote_count.gte=50",
    mediaType: "movie",
  },
  {
    id: "thriller",
    title: "Thrillers",
    endpoint:
      "/discover/movie?with_genres=53&sort_by=popularity.desc&vote_count.gte=100",
    mediaType: "movie",
  },
  {
    id: "docs",
    title: "Documentaries",
    endpoint:
      "/discover/movie?with_genres=99&sort_by=popularity.desc&vote_count.gte=20",
    mediaType: "movie",
  },
  {
    id: "animation",
    title: "Animation",
    endpoint:
      "/discover/movie?with_genres=16&sort_by=popularity.desc&vote_count.gte=50",
    mediaType: "movie",
  },
  {
    id: "anime-tv",
    title: "Anime Series",
    endpoint:
      "/discover/tv?with_genres=16&sort_by=popularity.desc&vote_count.gte=20",
    mediaType: "tv",
  },
  {
    id: "crime-tv",
    title: "Crime TV Shows",
    endpoint:
      "/discover/tv?with_genres=80&sort_by=popularity.desc&vote_count.gte=50",
    mediaType: "tv",
  },
];


const GENRE_MAP = {};


const appState = {
  page: "home",
  hero: null,
  heroRequest: 0,
  detailItem: null,
  detailSeason: null,
  trending: null,
  myListCache: null,
};


const searchState = {
  searchTimer: null,
  suggestTimer: null,
  filter: null,
  query: "",
  page: 1,
  filterPaging: 1,
  items: [],
  type: "all",
  sort: "rating",
  fetchingMore: false,
};


const tasteState = {
  profileCache: null,
  candidatesCache: null,
};


const uiState = {
  listSort: "recent",
  syncTimer: null,
  toastTimer: null,
  detailSwitchTimer: null,
  detailRequest: 0,
  episodeRequest: 0,
  detailReturnFocus: null,
  playerReturnFocus: null,
};


function myListKey(id, type) {
  return `${type}_${id}`;
}


const CACHE_TTL = 30 * 60 * 1000;


async function tmdb(ep, extra = {}) {
  let url;
  if (IS_LOCAL) {
    const sep = ep.includes("?") ? "&" : "?";
    url = `${BASE}${ep}${sep}api_key=${API_KEY}&language=en-US`;
    Object.entries(extra).forEach(
      ([k, v]) => (url += `&${k}=${encodeURIComponent(v)}`),
    );
  } else {
    const params = new URLSearchParams({ ep, ...extra });
    url = `/api/tmdb?${params.toString()}`;
  }

  const cacheKey = "tmdb_" + ep + JSON.stringify(extra);
  if (!Object.keys(extra).includes("query")) {
    try {
      const cached = sessionStorage.getItem(cacheKey);
      if (cached) {
        const { data, ts } = JSON.parse(cached);
        if (Date.now() - ts < CACHE_TTL) return data;
      }
    } catch (_) {}
  }

  const r = await fetch(url);
  if (!r.ok) throw new Error(`TMDB ${r.status}`);
  const data = await r.json();

  if (!Object.keys(extra).includes("query")) {
    try {
      sessionStorage.setItem(
        cacheKey,
        JSON.stringify({ data, ts: Date.now() }),
      );
    } catch (_) {}
  }
  return data;
}


const UNRELEASED_STATUSES = [
  "Rumored",
  "Planned",
  "In Production",
  "Post Production",
  "Canceled",
];

const HOME_RELEASE_TYPES = [4, 5, 6]; // Digital, Physical, TV

const NOT_PLAYABLE = ["unreleased", "premiere", "theatrical"];
const BLOCKED_PLAYBACK_STATUSES = ["unreleased", "premiere"];


function parseReleaseDate(value) {
  if (!value) return null;
  const raw = String(value);
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00` : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}


// new Date("2026") is Jan 1 2026, so a bare future year silently looks like an
// old catalog title. Only completed years count as released on their own.
function releasedByDate(value) {
  const raw = String(value || "").trim();
  if (!raw) return null;
  if (/^\d{4}$/.test(raw)) return Number(raw) < new Date().getFullYear();
  const d = parseReleaseDate(raw);
  return d ? d.getTime() <= Date.now() : null;
}


// Returns true / false / null (null = no usable date, so status rules decide).
function releaseStatus(item, detail) {
  return releasedByDate(
    detail?.release_date ||
      detail?.first_air_date ||
      item?.releaseDate ||
      item?.release_date ||
      item?.first_air_date ||
      item?.date,
  );
}


// Permissive for unknown dates (older catalog entries often omit one), strict
// for anything we can prove is still in the future.
function isReleased(item, detail) {
  if (!item) return false;
  const dateStatus = releaseStatus(item, detail);
  if (dateStatus !== null) return dateStatus;
  return !UNRELEASED_STATUSES.includes(item.releaseStatus);
}


function isRecent(dateStr, days = 14) {
  const date = parseReleaseDate(dateStr);
  if (!date) return false;
  const diff = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24);
  return diff >= 0 && diff <= days;
}


function isUnreleased(item) {
  return Boolean(item) && !isReleased(item);
}


function releaseLabel(item) {
  const raw = item?.releaseDate || item?.date;
  if (/^\d{4}$/.test(String(raw || "").trim())) {
    const year = Number(raw);
    return year > new Date().getFullYear() ? String(year) : "";
  }
  const date = parseReleaseDate(raw);
  if (!date || date.getTime() <= Date.now()) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

// Vote counts curate recommendations; they say nothing about whether a title
// can actually be played. Availability comes from status + release-date types.

function pickReleaseInfo(data, type) {
  if (type !== "movie") return null;
  const regions = data?.release_dates?.results || [];
  const us = regions.find((r) => r.iso_3166_1 === "US");
  const usDated = us && (us.release_dates || []).some((d) => d.release_date);
  const sources = usDated ? [us] : regions;
  const dated = sources
    .flatMap((r) => r.release_dates || [])
    .map((d) => ({ type: Number(d.type), date: parseReleaseDate(d.release_date) }))
    .filter((d) => d.type > 0 && d.date);
  if (!dated.length) return null;

  const now = Date.now();
  const released = dated.filter((d) => d.date.getTime() <= now);
  const within90Days = (d) => now - d.date.getTime() <= 90 * 86400000;
  return {
    releaseTypes: [...new Set(dated.map((d) => d.type))].sort((a, b) => a - b),
    hasDigital: released.some((d) => d.type === 4),
    hasHomeRelease: released.some((d) => HOME_RELEASE_TYPES.includes(d.type)),
    premiereOnly: dated.every((d) => d.type === 1),
    recentPremiere: released.some((d) => d.type === 1 && within90Days(d)),
    recentTheatrical: released.some((d) => [2, 3].includes(d.type) && within90Days(d)),
  };
}


function playbackStatus(item) {
  if (!item) return "unknown";
  if (isUnreleased(item)) return "unreleased";
  if (item.type !== "movie") return "available";
  const info = item.releaseInfo;
  if (!info) return "unknown";
  if (info.hasHomeRelease) return "available";
  if (info.premiereOnly && info.recentPremiere) return "premiere";
  if (info.recentTheatrical) return "theatrical";
  // Older catalog titles often only list their theatrical date on TMDB.
  return "available";
}


function isPlaybackBlocked(item) {
  return BLOCKED_PLAYBACK_STATUSES.includes(playbackStatus(item));
}


function unavailableMessage(item) {
  if (item?.releaseStatus === "Canceled")
    return `${item.title} was canceled and won't play.`;
  const status = playbackStatus(item);
  if (status === "premiere")
    return `${item.title} has only premiered so far - a public release isn't confirmed.`;
  if (status === "theatrical")
    return `${item.title} is only in theaters, so streaming may not work.`;
  const when = releaseLabel(item);
  return when
    ? `${item.title} isn't out yet - releases ${when}. It likely won't play.`
    : `${item.title} isn't out yet. It likely won't play.`;
}


function warnUnreleased(item) {
  showToast(unavailableMessage(item));
}

// Detail requests include artwork, ratings, and trailers in one round trip.

const DETAIL_EXTRA = {
  append_to_response: "images,release_dates,content_ratings,videos",
  include_image_language: "en,null",
};


function pickTitleLogo(data) {
  const logos = data?.images?.logos || [];
  const logo =
    logos.find((l) => l.iso_639_1 === "en" && l.file_path) ||
    logos.find((l) => l.file_path);
  return logo ? `${IMG}/w500${logo.file_path}` : null;
}


function pickCertification(data, type) {
  if (type === "tv") {
    const us = (data?.content_ratings?.results || []).find(
      (r) => r.iso_3166_1 === "US",
    );
    return us?.rating || null;
  }
  const us = (data?.release_dates?.results || []).find(
    (r) => r.iso_3166_1 === "US",
  );
  return (us?.release_dates || []).find((d) => d.certification)?.certification || null;
}


function pickTrailer(data) {
  const vids = (data?.videos?.results || []).filter((v) => v.site === "YouTube");
  const trailer =
    vids.find((v) => v.type === "Trailer" && v.official) ||
    vids.find((v) => v.type === "Trailer") ||
    vids.find((v) => v.type === "Teaser");
  return trailer?.key || null;
}


function heroNeedsTrailer(item) {
  return isPlaybackBlocked(item);
}


function norm(item, fallback) {
  const mt = item.media_type || fallback || "movie";
  if (mt === "person") return null;
  return {
    id: String(item.id),
    title: item.title || item.name || "",
    type: mt,
    poster: item.poster_path ? `${IMG}/w500${item.poster_path}` : null,
    backdrop: item.backdrop_path ? `${IMG}/w1280${item.backdrop_path}` : null,
    backdropOriginal: item.backdrop_path
      ? `${IMG}/original${item.backdrop_path}`
      : null,
    releaseStatus: item.status || item.release_status || "",
    desc: item.overview || "",
    rating: item.vote_average ? item.vote_average.toFixed(1) : null,
    vote: Number(item.vote_average) || 0,
    year: (item.release_date || item.first_air_date || "").slice(0, 4) || null,
    date: item.release_date || item.first_air_date || "",
    releaseDate: (item.release_date || item.first_air_date || "").trim(),
    genreIds: item.genre_ids || [],
    popularity: item.popularity || 0,
    voteCount: Number(item.vote_count) || 0,
    releaseInfo: pickReleaseInfo(item, mt),
    titleLogo: pickTitleLogo(item),
    certification: pickCertification(item, mt),
    trailerKey: pickTrailer(item),
  };
}


async function loadGenres() {
  try {
    const [m, t] = await Promise.all([
      tmdb("/genre/movie/list"),
      tmdb("/genre/tv/list"),
    ]);
    [...(m.genres || []), ...(t.genres || [])].forEach(
      (g) => (GENRE_MAP[g.id] = g.name),
    );
    buildFilterMenu();
  } catch (e) {}
}


function buildFilterMenu() {
  const box = document.getElementById("filter-dropdown");
  const genres = Object.entries(GENRE_MAP).sort((a, b) =>
    a[1].localeCompare(b[1]),
  );
  const uniqueGenres = [];
  const seenNames = new Set();
  genres.forEach(([id, name]) => {
    if (name === "Western" || name === "Westerns") return; // Skip Western
    if (!seenNames.has(name)) {
      seenNames.add(name);
      uniqueGenres.push({ id, name });
    }
  });

  if (!seenNames.has("Anime")) {
    uniqueGenres.push({ id: "16", name: "Anime" });
  }

  box.innerHTML = uniqueGenres
    .map((g) => `<div class="filter-item" data-id="${g.id}">${g.name}</div>`)
    .join("");
  box.querySelectorAll(".filter-item").forEach((el) => {
    el.onclick = () => {
      const id = el.dataset.id;
      const name = el.textContent;
      applyFilter(id, name);
      box.classList.remove("open");
      const fb = document.getElementById("filter-btn");
      if (fb) fb.classList.remove("open");
      const mobileBtn = document.getElementById("mobile-filter-btn");
      if (mobileBtn) {
        mobileBtn.classList.remove("active");
        mobileBtn.setAttribute("aria-expanded", "false");
      }
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
  });
}


function genreNames(ids) {
  return (ids || []).map((i) => GENRE_MAP[i]).filter(Boolean);
}


function getLikes() {
  return readJsonArray("vk_likes");
}


function getRating(id, type) {
  const hit = getLikes().find(
    (i) => String(i.id) === String(id) && i.type === type,
  );
  return hit ? hit.ratingChoice || "like" : null;
}


function setItemRating(item, ratingChoice) {
  let likes = getLikes();
  likes = likes.filter(
    (i) => !(String(i.id) === String(item.id) && i.type === item.type),
  );
  likes.unshift({
    id: item.id,
    title: item.title,
    type: item.type,
    poster: item.poster,
    backdrop: item.backdrop,
    desc: item.desc,
    rating: item.rating,
    year: item.year,
    genreIds: item.genreIds || [],
    ratingChoice,
  });
  safeStorageSet("vk_likes", JSON.stringify(likes.slice(0, 100)));
  invalidateTasteProfile();
  buildTasteRow();
  showToast(
    ratingChoice === "love"
      ? "Loved"
      : ratingChoice === "dislike"
        ? "Disliked"
        : "Liked",
  );
}


function clearItemRating(item) {
  const likes = getLikes().filter(
    (i) => !(String(i.id) === String(item.id) && i.type === item.type),
  );
  safeStorageSet("vk_likes", JSON.stringify(likes));
  invalidateTasteProfile();
  buildTasteRow();
  showToast("Rating removed");
}


function invalidateTasteProfile() {
  tasteState.profileCache = null;
  tasteState.candidatesCache = null;
}


function voteCountOf(item) {
  return Number(item?.voteCount ?? item?.vote_count) || 0;
}


// Recommendations are already ranked by TMDB. Only prune the low-signal tail
// when enough better-voted titles exist to fill a row.
function keepHighSignal(items) {
  const list = (items || []).filter(Boolean);
  const strong = list.filter((i) => voteCountOf(i) >= 20);
  return strong.length >= 3 || strong.length >= Math.ceil(list.length / 2)
    ? strong
    : list;
}


async function recommendationResults(seed, path) {
  try {
    const data = await tmdb(`/${seed.type}/${seed.id}/${path}`);
    return data?.results || [];
  } catch (_) {
    return [];
  }
}


async function fetchTasteCandidates() {
  const taste = getTasteProfile();
  if (!taste.hasTaste || !taste.topGenres.length) return [];
  if (tasteState.candidatesCache) return tasteState.candidatesCache;

  const seeds = [
    ...getLikes().filter((i) => i.ratingChoice !== "dislike"),
    ...readJsonArray("vk_hist"),
  ]
    .filter((i) => i && i.id != null && i.type)
    .slice(0, 5);

  const batches = await Promise.all(
    seeds.map(async (seed) => {
      const recommended = await recommendationResults(seed, "recommendations");
      const list = recommended.length
        ? recommended
        : await recommendationResults(seed, "similar");
      return keepHighSignal(list)
        .map((r) => norm(r, seed.type))
        .filter(Boolean);
    }),
  );

  const seen = new Set();
  tasteState.candidatesCache = batches.flat().filter((item) => {
    const key = `${item.type}:${item.id}`;
    if (taste.seenIds.has(key) || seen.has(key) || !item.poster) return false;
    if (isUnreleased(item)) return false;
    if (!item.genreIds.some((id) => taste.topGenres.includes(id))) return false;
    seen.add(key);
    return true;
  });
  return tasteState.candidatesCache;
}


function getTasteProfile() {
  if (tasteState.profileCache) return tasteState.profileCache;
  const likes = getLikes();
  const hist = readJsonArray("vk_hist");

  const genreScores = new Map();
  const typeScores = new Map();
  const seenIds = new Set();

  const addTaste = (item, weight) => {
    seenIds.add(`${item.type}:${item.id}`);
    typeScores.set(item.type, (typeScores.get(item.type) || 0) + weight);
    (item.genreIds || []).forEach((id) => {
      genreScores.set(id, (genreScores.get(id) || 0) + weight);
    });
  };

  likes.forEach((item) => {
    if (item.ratingChoice === "dislike") addTaste(item, -1.5);
    else addTaste(item, item.ratingChoice === "love" ? 3 : 1);
  });

  hist
    .filter((item) => (item.genreIds || []).length)
    .slice(0, 20)
    .forEach((item, index) => addTaste(item, index === 0 ? 1 : 0.6));

  const positiveGenres = [...genreScores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);
  const positiveTypes = [...typeScores.entries()]
    .filter(([, score]) => score > 0)
    .sort((a, b) => b[1] - a[1]);

  tasteState.profileCache = {
    genreScores,
    typeScores,
    seenIds,
    topGenres: positiveGenres.slice(0, 3).map(([id]) => id),
    topTypes: positiveTypes.map(([type]) => type),
    hasTaste: positiveGenres.length > 0 || positiveTypes.length > 0,
  };
  return tasteState.profileCache;
}


function computeMatch(item) {
  const taste = getTasteProfile();
  const genres = item?.genreIds || [];
  if (!taste.hasTaste || !genres.length) return null;

  let positive = 0;
  let negative = 0;
  let positiveHits = 0;
  genres.forEach((id) => {
    const score = taste.genreScores.get(id) || 0;
    if (score > 0) {
      positive += score;
      positiveHits += 1;
    } else {
      negative += Math.abs(score);
    }
  });
  // Only give a personalized match when a positive taste tag is touched.
  if (!positiveHits) return null;

  const votes = Number(item.voteCount) || 0;
  const vote = Number(item.vote ?? item.rating) || 0;
  // Dividing by at least two stops a single-genre title from scoring a perfect
  // genre match off one tag, and coverage keeps one-tag titles out of the 90s.
  const overlap =
    Math.min(1, positive / Math.max(genres.length, 2) / 3) *
    Math.min(1, genres.length / 2);
  const quality = Math.min(1, Math.max(0, (vote - 2.5) / 5.5));
  const confidence = Math.min(1, Math.log10(1 + votes) / 4);
  const typeBonus = taste.topTypes.includes(item.type) ? 2 : 0;
  const premium = vote >= 7.5 && genres.length >= 2 && overlap >= 0.8 ? 5 : 0;

  const raw =
    42 +
    overlap * 18 +
    quality * 25 +
    confidence * 4 +
    typeBonus +
    premium -
    negative * 6;
  const numericId = Number(item.id);
  const offset = Number.isFinite(numericId) ? (numericId % 5) - 2 : 0;
  return Math.max(5, Math.min(98, Math.round(raw) + offset));
}


function getMyList() {
  if (appState.myListCache) return appState.myListCache;
  appState.myListCache = readJsonArray("vk_mylist");
  return appState.myListCache;
}


function isInMyList(id, type) {
  const key = myListKey(id, type);
  return getMyList().some((i) => myListKey(i.id, i.type) === key);
}


function saveHistory(item) {
  let h = readJsonArray("vk_hist");
  h = h.filter(
    (x) => !(String(x.id) === String(item.id) && x.type === item.type),
  );
  h.unshift({
    id: item.id,
    title: item.title,
    type: item.type,
    poster: item.poster,
    backdrop: item.backdrop,
    desc: item.desc,
    rating: item.rating,
    year: item.year,
    date: item.date || "",
    genreIds: item.genreIds || [],
  });
  safeStorageSet("vk_hist", JSON.stringify(h.slice(0, 30)));
  invalidateTasteProfile();
}


function removeProgressForItem(item) {
  const showKey = `vk_p_${item.type}_${item.id}`;
  safeStorageRemove(showKey);
  if (item.type !== "tv") return;

  const episodePrefix = `vk_p_tv_${item.id}_s`;
  safeStorageKeys()
    .filter((key) => key.startsWith(episodePrefix))
    .forEach((key) => safeStorageRemove(key));
}


function saveProgress(data) {
  if (!data || !data.id || !data.mediaType) return;
  const id = String(data.id);
  const mediaType = data.mediaType;
  const season = mediaType === "tv" ? Number(data.season) || null : null;
  const episode = mediaType === "tv" ? Number(data.episode) || null : null;

  let existing = null;
  if (mediaType === "tv" && season && episode) {
    existing = getProgress(id, mediaType, season, episode);
    if (!existing) {
      const showProgress = getProgress(id, mediaType);
      if (
        showProgress &&
        Number(showProgress.season) === season &&
        Number(showProgress.episode) === episode
      ) {
        existing = showProgress;
      }
    }
  } else {
    existing = getProgress(id, mediaType);
  }

  const newCurrentTime = Number(data.currentTime) || 0;
  const newDuration = Number(data.duration) || 0;
  const newProgress = Number(data.progress) || 0;
  const current = playerState.current;
  const sameActiveItem =
    current &&
    String(current.id) === id &&
    current.type === mediaType &&
    (mediaType !== "tv" ||
      ((!season || Number(current.season) === season) &&
        (!episode || Number(current.episode) === episode)));

  if (
    !data.isExplicitSeek &&
    existing &&
    existing.currentTime > 5 &&
    newCurrentTime < 5 &&
    newProgress < 1
  ) {
    return;
  }

  const referenceTime = Math.max(
    existing ? Number(existing.currentTime) || 0 : 0,
    sameActiveItem ? Number(current.expectedResume) || 0 : 0,
  );
  if (
    sameActiveItem &&
    !current.userSeeked &&
    !data.isExplicitSeek &&
    referenceTime > 15 &&
    newProgress < 95 &&
    newCurrentTime < referenceTime - 15
  ) {
    return;
  }

  const payload = {
    id,
    mediaType,
    currentTime: data.isExplicitSeek
      ? newCurrentTime
      : newCurrentTime > 0
        ? newCurrentTime
        : existing
          ? existing.currentTime || 0
          : 0,
    duration: newDuration > 0
      ? newDuration
      : existing
        ? existing.duration || 0
        : 0,
    progress: data.isExplicitSeek
      ? newProgress
      : newProgress > 0
        ? newProgress
        : existing
          ? existing.progress || 0
          : 0,
    season: season || (existing ? existing.season : null),
    episode: episode || (existing ? existing.episode : null),
    updatedAt: Date.now(),
  };

  const showKey = `vk_p_${mediaType}_${id}`;
  safeStorageSet(showKey, JSON.stringify(payload));
  if (mediaType === "tv" && payload.season && payload.episode) {
    const epKey = `vk_p_tv_${id}_s${payload.season}_e${payload.episode}`;
    safeStorageSet(epKey, JSON.stringify(payload));
  }
}


function getProgress(id, type, season, episode) {
  const key =
    type === "tv" && season && episode
      ? `vk_p_tv_${id}_s${season}_e${episode}`
      : `vk_p_${type}_${id}`;
  const r = safeStorageGet(key);
  if (!r) return null;
  try {
    return JSON.parse(r);
  } catch (_) {
    safeStorageRemove(key);
    return null;
  }
}

// Single source of truth for "Resume" wording. Every surface (hero, card,
// detail button, episode row) derives its label from this so they cannot
// disagree about which episode a user was watching.

function resumeDescriptor(item) {
  if (!item) return null;
  const pr = getProgress(item.id, item.type);
  if (!pr || (pr.progress || 0) >= 95) return null;
  if (item.type === "tv") {
    const season = Number(pr.season);
    const episode = Number(pr.episode);
    if (!season || !episode) return null;
    return {
      label: `Resume S${season}:E${episode}`,
      season,
      episode,
      progress: pr.progress || 0,
    };
  }
  if ((pr.currentTime || 0) > 0)
    return { label: "Resume", progress: pr.progress || 0 };
  return null;
}


function isRecord(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}


function isOptionalText(value, maxLength) {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.length <= maxLength)
  );
}


function isTmdbImage(value) {
  if (value === undefined || value === null) return true;
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return (
      url.origin === "https://image.tmdb.org" &&
      url.pathname.startsWith("/t/p/")
    );
  } catch (_) {
    return false;
  }
}


function isSyncMediaItem(value) {
  if (!isRecord(value)) return false;
  const fields = new Set([
    "id",
    "title",
    "type",
    "poster",
    "backdrop",
    "desc",
    "rating",
    "year",
    "date",
    "releaseStatus",
    "genreIds",
    "ratingChoice",
  ]);
  if (Object.keys(value).some((key) => !fields.has(key))) return false;
  if (
    !/^\d+$/.test(String(value.id || "")) ||
    typeof value.title !== "string" ||
    value.title.length > 300 ||
    !["movie", "tv"].includes(value.type) ||
    !isTmdbImage(value.poster) ||
    !isTmdbImage(value.backdrop) ||
    !isOptionalText(value.desc, 5000) ||
    !isOptionalText(value.year, 4) ||
    !isOptionalText(value.date, 10) ||
    !isOptionalText(value.releaseStatus, 40)
  )
    return false;
  if (
    value.rating !== undefined &&
    value.rating !== null &&
    !(
      (typeof value.rating === "string" || typeof value.rating === "number") &&
      Number.isFinite(Number(value.rating)) &&
      Number(value.rating) >= 0 &&
      Number(value.rating) <= 10
    )
  )
    return false;
  if (
    value.genreIds !== undefined &&
    (!Array.isArray(value.genreIds) ||
      value.genreIds.length > 30 ||
      value.genreIds.some(
        (id) => !Number.isInteger(id) || id < 0,
      ))
  )
    return false;
  return (
    value.ratingChoice === undefined ||
    ["dislike", "like", "love"].includes(value.ratingChoice)
  );
}


function isSyncProgress(key, value) {
  const match = key.match(/^vk_p_(movie|tv)_(\d+)(?:_s(\d+)_e(\d+))?$/);
  if (!match || !isRecord(value)) return false;
  const fields = new Set([
    "id",
    "mediaType",
    "currentTime",
    "duration",
    "progress",
    "season",
    "episode",
    "updatedAt",
  ]);
  if (
    Object.keys(value).some((field) => !fields.has(field)) ||
    String(value.id) !== match[2] ||
    value.mediaType !== match[1]
  )
    return false;
  const numbers = [value.currentTime, value.duration, value.progress].map(
    Number,
  );
  if (
    numbers.some((number) => !Number.isFinite(number) || number < 0) ||
    numbers[2] > 100
  )
    return false;
  if (
    value.updatedAt !== undefined &&
    !Number.isFinite(Number(value.updatedAt))
  )
    return false;
  if (match[3]) {
    return (
      match[1] === "tv" &&
      Number(match[3]) > 0 &&
      Number(match[4]) > 0 &&
      Number(value.season) === Number(match[3]) &&
      Number(value.episode) === Number(match[4])
    );
  }
  if (value.season != null || value.episode != null) {
    return (
      match[1] === "tv" &&
      Number(value.season) > 0 &&
      Number(value.episode) > 0
    );
  }
  return true;
}


function isValidSyncData(parsed) {
  if (
    !isRecord(parsed) ||
    parsed.v !== 1 ||
    !Number.isFinite(parsed.t) ||
    !isRecord(parsed.d)
  )
    return false;
  const entries = Object.entries(parsed.d);
  if (!entries.length || entries.length > 5000) return false;
  let progressCount = 0;
  return entries.every(([key, value]) => {
    if (key === "vk_hist")
      return (
        Array.isArray(value) &&
        value.length <= 30 &&
        value.every(isSyncMediaItem)
      );
    if (key === "vk_mylist" || key === "vk_likes")
      return (
        Array.isArray(value) &&
        value.length <= 100 &&
        value.every(isSyncMediaItem)
      );
    if (key === "vk_player")
      return (
        typeof value === "string" &&
        Object.prototype.hasOwnProperty.call(PROVIDERS, value)
      );
    if (key.startsWith("vk_p_")) {
      progressCount++;
      return progressCount <= 5000 && isSyncProgress(key, value);
    }
    return false;
  });
}

