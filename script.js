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
    buildUrl({ type, id, season, episode, progress, color }) {
      const c = color || "e50914";
      const resumeParam = progress > 5 ? `&t=${Math.floor(progress)}` : "";
      const brand = SITE_URL
        ? `&backbutton=${encodeURIComponent(SITE_URL)}${SITE_LOGO ? `&logo=${encodeURIComponent(SITE_LOGO)}` : ""}`
        : "";
      if (type === "tv") {
        return `${VIDSRC_BASE}/tv/${id}/${season}/${episode}?autoplay=true&colour=${c}&autonextepisode=true${brand}${resumeParam}`;
      }
      return `${VIDSRC_BASE}/movie/${id}?autoplay=true&colour=${c}${brand}${resumeParam}`;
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

function parseHash(hashStr) {
  if (!hashStr) return { mode: "page", page: "home" };

  let clean = String(hashStr).replace(/^#+/, "").replace(/^\/+/, "");
  if (!clean) return { mode: "page", page: "home" };

  if (["home", "movies", "tv", "mylist"].includes(clean)) {
    return { mode: "page", page: clean };
  }

  if (clean.startsWith("browse/")) {
    const raw = clean.slice(7).replace(/^#+/, "");
    const parts = raw.split("/").filter(Boolean);
    if (parts.length === 1) {
      return { mode: "browse", type: "movie", id: parts[0] };
    } else if (parts.length >= 2) {
      const type = parts[0] === "tv" ? "tv" : "movie";
      return { mode: "browse", type: type, id: parts[1] };
    }
  }

  if (clean.startsWith("watch/")) {
    const raw = clean.slice(6).replace(/^#+/, "");
    const parts = raw.split("/").filter(Boolean);
    if (parts.length === 1) {
      return { mode: "watch", type: "movie", id: parts[0] };
    } else if (parts.length >= 2) {
      const type = parts[0] === "tv" ? "tv" : "movie";
      return {
        mode: "watch",
        type: type,
        id: parts[1],
        season: parts[2],
        episode: parts[3],
      };
    }
  }

  if (clean.startsWith("movie/") || clean.startsWith("tv/")) {
    const parts = clean.split("/").filter(Boolean);
    return {
      mode: "watch",
      type: parts[0],
      id: parts[1],
      season: parts[2],
      episode: parts[3],
    };
  }

  if (/^\d+$/.test(clean)) {
    return { mode: "browse", type: "movie", id: clean };
  }

  return { mode: "page", page: "home" };
}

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

function resetSearchState() {
  clearTimeout(searchState.searchTimer);
  clearTimeout(searchState.suggestTimer);
  searchState.searchTimer = null;
  searchState.suggestTimer = null;
  searchState.filter = null;
  searchState.query = "";
  searchState.page = 1;
  searchState.filterPaging = 1;
  searchState.items = [];
  searchState.type = "all";
  searchState.sort = "rating";
  searchState.fetchingMore = false;

  const sortSelect = document.getElementById("result-sort");
  if (sortSelect) sortSelect.value = "rating";
  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.type === "all");
  });

  const sentinel = document.getElementById("infinite-scroll-sentinel");
  if (sentinel) sentinel.style.display = "";
}

const OVERLAY_SELECTOR =
  ".detail-overlay, .player-overlay, .trailer-overlay, .legal-overlay, .sync-overlay";

function isInsideOverlay(el) {
  return Boolean(el && el.closest && el.closest(OVERLAY_SELECTOR));
}

function rememberReturnFocus(slot, explicit = null) {
  const el = explicit || document.activeElement;
  if (
    el &&
    el !== document.body &&
    !isInsideOverlay(el) &&
    typeof el.focus === "function"
  )
    uiState[slot] = el;
}

function restoreReturnFocus(slot) {
  const el = uiState[slot];
  uiState[slot] = null;
  if (el && typeof el.focus === "function" && el.isConnected !== false)
    el.focus();
}

// Rebuilding the Continue Watching row must not yank the user away from the
// carousel item they were looking at when they closed the player.
function preserveViewportDuring(fn) {
  const y = typeof window.scrollY === "number" ? window.scrollY : 0;
  const tracks = Array.from(document.querySelectorAll(".slider-track")).map(
    (track) => [track, track.scrollLeft],
  );
  const continueTrack = document.querySelector(
    '[data-rowid="continue"] .slider-track',
  );
  const continueLeft = continueTrack ? continueTrack.scrollLeft : null;
  const result = fn();
  if (typeof window.scrollTo === "function") window.scrollTo(0, y);
  tracks.forEach(([track, left]) => {
    if (track && track.isConnected !== false) track.scrollLeft = left;
  });
  if (continueLeft !== null) {
    const next = document.querySelector('[data-rowid="continue"] .slider-track');
    if (next) next.scrollLeft = continueLeft;
  }
  return result;
}

// Escape must only ever dismiss one layer: search UI, then nested modals,
// then the player/detail underneath them.
function closeTopmostModal() {
  const suggestions = document.getElementById("search-suggestions");
  const searchWrap = document.getElementById("search-wrapper");
  if (suggestions && suggestions.classList.contains("active")) {
    hideSuggestions();
    return true;
  }
  if (searchWrap && searchWrap.classList.contains("open")) {
    searchWrap.classList.remove("open", "has-text");
    const input = document.getElementById("search-input");
    if (input) {
      input.value = "";
      input.blur();
    }
    doSearch("");
    hideSuggestions();
    return true;
  }
  const layers = [
    ["trailer-overlay", closeTrailer],
    ["legal-overlay", closeLegalModal],
    ["sync-overlay", closeSyncModal],
    ["player-overlay", closePlayer],
    ["detail-overlay", closeDetail],
  ];
  for (const [id, close] of layers) {
    const el = document.getElementById(id);
    if (el && el.classList.contains("active")) {
      close();
      return true;
    }
  }
  return false;
}

function myListKey(id, type) {
  return `${type}_${id}`;
}

const BASE_TITLE = "Dert — Movies & TV Shows";
const PAGE_TITLES = {
  home: "",
  movies: "Movies",
  tv: "TV Shows",
  mylist: "My List",
  filter: "Browse",
};

function setDocumentTitle(label) {
  document.title = label ? `${label} — Dert` : BASE_TITLE;
}

function setPageTitle() {
  const searchPage = document.getElementById("search-page");
  if (searchPage?.classList.contains("active")) {
    if (searchState.filter) {
      setDocumentTitle(searchState.filter.name);
      return;
    }
    if (searchState.query) {
      setDocumentTitle(`Search: ${searchState.query}`);
      return;
    }
  }
  setDocumentTitle(PAGE_TITLES[appState.page]);
}

function resetPlayerTipTimer(delay = 9000) {
  if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
  playerState.tipTimer = setTimeout(() => {
    const topActions = document.querySelector(".player-top-actions");
    if (topActions) topActions.classList.add("faded");
  }, delay);
}

function cyclePlayerSource(reloadIfPlaying = true) {
  const ids = Object.keys(PROVIDERS);
  const next = ids[(ids.indexOf(playerState.source) + 1) % ids.length];
  playerState.source = PROVIDERS[next] ? next : "vidlink";
  safeStorageSet("vk_player", playerState.source);

  const lbl = providerLabel();
  const playerText = document.getElementById("player-source-text");
  if (playerText) playerText.textContent = `Player: ${lbl}`;
  const quickText = document.getElementById("player-quick-source-text");
  if (quickText) quickText.textContent = `Player: ${lbl}`;

  showToast(`Player set to ${lbl}`);

  if (reloadIfPlaying && playerState.current && playerState.isOpen) {
    const s = playerState.current.season || 1;
    const e = playerState.current.episode || 1;
    const resumeAt = getResumePosition(playerState.current.id, playerState.current.type, s, e);
    const provider = PROVIDERS[playerState.source] || PROVIDERS.vidlink || PROVIDERS.vidy;
    const url = provider.buildUrl({
      type: playerState.current.type,
      id: playerState.current.id,
      season: s,
      episode: e,
      progress: resumeAt,
      color: "e50914",
    });

    const frame = document.getElementById("player-frame");
    if (frame) {
      frame.innerHTML = `<iframe src="${url}" allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture" allowfullscreen></iframe>`;
    }
  }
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

function parseReleaseDate(value) {
  if (!value) return null;
  const raw = String(value);
  const d = new Date(raw.length === 10 ? `${raw}T00:00:00` : raw);
  return Number.isNaN(d.getTime()) ? null : d;
}

function isRecent(dateStr, days = 14) {
  const date = parseReleaseDate(dateStr);
  if (!date) return false;
  const diff = (Date.now() - date.getTime()) / (1000 * 60 * 60 * 24);
  return diff >= 0 && diff <= days;
}

function isUnreleased(item) {
  if (!item) return false;
  if (UNRELEASED_STATUSES.includes(item.releaseStatus)) return true;
  const date = parseReleaseDate(item.date);
  return Boolean(date && date.getTime() > Date.now());
}

function releaseLabel(item) {
  const date = parseReleaseDate(item?.date);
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

function unavailableMessage(item) {
  if (item?.releaseStatus === "Canceled")
    return `${item.title} was canceled and won't play.`;
  const status = playbackStatus(item);
  if (status === "premiere")
    return `${item.title} has only premiered so far — a public release isn't confirmed.`;
  if (status === "theatrical")
    return `${item.title} is in theaters, not confirmed for streaming yet.`;
  const when = releaseLabel(item);
  return when
    ? `${item.title} isn't out yet — releases ${when}. It likely won't play.`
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
  return NOT_PLAYABLE.includes(playbackStatus(item));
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
    year: (item.release_date || item.first_air_date || "").slice(0, 4) || null,
    date: item.release_date || item.first_air_date || "",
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
    };
  });
}

function genreNames(ids) {
  return (ids || []).map((i) => GENRE_MAP[i]).filter(Boolean);
}

async function loadHomeData() {
  // Genres and rows are independent, so load them together and render once.
  const [, rowResults] = await Promise.all([loadGenres(), fetchAllRows()]);
  const usable = (rowResults || []).filter(
    (r) => r && r.status === "fulfilled" && (r.value?.items || []).length,
  );
  if (!usable.length) throw new Error("No home rows available");
  renderAllRows(rowResults);
}

async function finishHomeBoot() {
  await pickHero();
  buildContinueRow();
  buildTasteRow();
  setupInfiniteScroll();
}

function renderHomeError() {
  const main = document.getElementById("main-rows");
  const hero = document.getElementById("hero");
  if (hero) {
    hero.classList.remove("is-loading");
    hero.style.display = "none";
  }
  if (!main) return;
  main.innerHTML = errorMarkup(
    "Couldn't load titles",
    "We couldn't reach the catalog. Check your connection and try again.",
  );
  bindRetry(main, retryBoot);
}

async function retryBoot() {
  const hero = document.getElementById("hero");
  if (hero) hero.style.display = "";
  renderRowsSkeleton();
  renderHeroSkeleton();
  try {
    await loadHomeData();
    await finishHomeBoot();
    setPageTitle();
  } catch (e) {
    console.error("Boot retry", e);
    renderHomeError();
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  wireListeners();
  syncMyListCount();
  setPageTitle();
  const route = parseHash(window.location.hash);
  if (route.mode === "page" && ["movies", "tv", "mylist"].includes(route.page)) {
    appState.page = route.page;
  }

  renderRowsSkeleton();
  renderHeroSkeleton();
  // Skeletons now occupy the real layout, so the full-screen loader can step
  // aside immediately instead of hiding an empty page.
  hideLoader();

  try {
    await loadHomeData();
    await finishHomeBoot();

    // Deep links run only after the home data is ready, so cards/detail have
    // everything they need without a magic timeout race.
    if (route.mode === "browse") {
      await loadDetailFromUrl(route.type, route.id);
    } else if (route.mode === "watch") {
      await loadPlayerFromUrl(route.type, route.id, route.season, route.episode);
    } else if (appState.page !== "home") {
      navTo(appState.page, false, false);
    }
  } catch (e) {
    console.error("Boot", e);
    renderHomeError();
  }
});

function setupInfiniteScroll() {
  const sentinel = document.getElementById("infinite-scroll-sentinel");
  const observer = new IntersectionObserver(
    (entries) => {
      if (entries[0].isIntersecting && !searchState.fetchingMore) {
        loadNextPage();
      }
    },
    { rootMargin: "400px" },
  );
  observer.observe(sentinel);
}

async function loadNextPage() {
  const sp = document.getElementById("search-page");
  if (!sp.classList.contains("active")) return;

  searchState.fetchingMore = true;
  const loader = document.getElementById("search-loading");
  loader.classList.add("active");

  try {
    let results = [];
    if (searchState.filter) {
      searchState.filterPaging++;
      const params = { with_genres: searchState.filter.id, page: searchState.filterPaging };
      if (searchState.filter.name === "Anime") params.with_original_language = "ja";
      const [m, t] = await Promise.all([
        tmdb("/discover/movie", params),
        tmdb("/discover/tv", params),
      ]);
      results = [
        ...(m.results || []).map((r) => norm(r, "movie")),
        ...(t.results || []).map((r) => norm(r, "tv")),
      ];
    } else if (searchState.query) {
      searchState.page++;
      // Page 1 uses /search/multi, so later pages must too. Mixing per-type
      // endpoints here would skip items from the first mixed page.
      const data = await tmdb("/search/multi", {
        query: searchState.query,
        page: searchState.page,
      });
      results = (data.results || []).map((r) => norm(r)).filter(Boolean);
    }

    const items = results.filter((i) => i && i.poster);
    const seen = new Set(searchState.items.map((i) => `${i.type}_${i.id}`));
    searchState.items = searchState.items.concat(
      items.filter((i) => !seen.has(`${i.type}_${i.id}`)),
    );
    renderResultGrid();

    if (results.length === 0) {
      document.getElementById("infinite-scroll-sentinel").style.display =
        "none";
    }
  } catch (e) {
    console.error("Paging error", e);
  } finally {
    searchState.fetchingMore = false;
    loader.classList.remove("active");
  }
}

async function fetchItemFromUrl(type, id) {
  const data = await tmdb(`/${type}/${id}`, DETAIL_EXTRA);
  return norm(
    {
      id: data.id,
      title: data.title || data.name || "",
      type,
      media_type: type,
      poster_path: data.poster_path,
      backdrop_path: data.backdrop_path,
      overview: data.overview,
      vote_average: data.vote_average,
      release_date: data.release_date,
      first_air_date: data.first_air_date,
      genre_ids: (data.genres || []).map((g) => g.id),
      status: data.status,
      release_status: data.release_status,
      vote_count: data.vote_count,
      images: data.images,
      release_dates: data.release_dates,
      content_ratings: data.content_ratings,
      videos: data.videos,
    },
    type,
  );
}

async function loadDetailFromUrl(type, id) {
  try {
    openDetail(await fetchItemFromUrl(type, id), false);
  } catch (e) {
    console.error("Failed to load item from URL", e);
  }
}

async function loadPlayerFromUrl(type, id, season, episode) {
  try {
    playContent(
      await fetchItemFromUrl(type, id),
      season ? parseInt(season, 10) : undefined,
      episode ? parseInt(episode, 10) : undefined,
      false,
    );
  } catch (e) {
    console.error("Failed to load player item from URL", e);
  }
}

// Fetch phase: safe to run concurrently with loadGenres() because nothing is
// rendered here. Rendering happens only after both are ready.
async function fetchAllRows() {
  const BATCH_SIZE = 10;
  const allResults = [];
  for (let i = 0; i < ROWS.length; i += BATCH_SIZE) {
    const batch = ROWS.slice(i, i + BATCH_SIZE);
    const tasks = batch.map(async (cfg) => {
      let ep = cfg.endpoint;
      if (ep.includes("/discover/")) {
        const page = Math.floor(Math.random() * 3) + 1;
        ep += `&page=${page}`;
      }
      const data = await tmdb(ep);
      if (cfg.id === "trending") appState.trending = data;
      return {
        cfg,
        items: (data.results || [])
          .map((r) => norm(r, cfg.mediaType))
          .filter(Boolean),
      };
    });
    allResults.push(...(await Promise.allSettled(tasks)));
  }
  return allResults;
}

// Placeholders reserve the real layout up front, so the page never jumps
// when network responses arrive.
function skeletonCard() {
  return '<div class="card skeleton" aria-hidden="true"></div>';
}

function renderRowsSkeleton() {
  const main = document.getElementById("main-rows");
  if (!main) return;
  main.innerHTML = Array.from({ length: 4 }, () => `
    <section class="content-row skeleton-row" aria-hidden="true">
      <div class="row-head"><div class="skeleton skeleton-title"></div></div>
      <div class="slider-wrap"><div class="slider-track">
        ${Array.from({ length: 6 }, skeletonCard).join("")}
      </div></div>
    </section>`).join("");
}

function renderHeroSkeleton() {
  const hero = document.getElementById("hero");
  if (!hero) return;
  hero.classList.add("is-loading");
  const title = document.getElementById("hero-title");
  const overview = document.getElementById("hero-overview");
  const meta = document.getElementById("hero-metadata");
  const typeText = document.getElementById("hero-type-text");
  if (title) title.classList.add("skeleton", "skeleton-hero-title");
  if (overview) overview.classList.add("skeleton", "skeleton-hero-text");
  if (meta) meta.innerHTML = '<span class="skeleton skeleton-hero-meta"></span>';
  if (typeText) typeText.textContent = "";
  // No half-wired buttons while the hero item is still unknown.
  ["hero-play-btn", "hero-info-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = true;
  });
}

function clearHeroSkeleton() {
  const hero = document.getElementById("hero");
  if (hero) hero.classList.remove("is-loading");
  ["hero-title", "hero-overview"].forEach((id) => {
    document.getElementById(id)?.classList.remove(
      "skeleton", "skeleton-hero-title", "skeleton-hero-text",
    );
  });
  ["hero-play-btn", "hero-info-btn"].forEach((id) => {
    const btn = document.getElementById(id);
    if (btn) btn.disabled = false;
  });
}

function renderGridSkeleton(grid, count = 12) {
  if (!grid) return;
  grid.innerHTML = Array.from({ length: count }, skeletonCard).join("");
}

function renderSimilarSkeleton() {
  const sg = document.getElementById("similar-grid");
  if (!sg) return;
  sg.innerHTML = Array.from(
    { length: 6 },
    () => '<div class="sim-card skeleton" aria-hidden="true"></div>',
  ).join("");
}

function renderEpisodesSkeleton() {
  const list = document.getElementById("episodes-list");
  if (!list) return;
  list.innerHTML = Array.from(
    { length: 4 },
    () => '<div class="ep-card skeleton" aria-hidden="true"></div>',
  ).join("");
}

function errorMarkup(title, message, secondaryHtml = "", compact = false) {
  return `
    <div class="empty-state error-state${compact ? " compact" : ""}">
      <svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#ff4444" stroke-width="1">
        <circle cx="12" cy="12" r="10"></circle>
        <line x1="12" y1="8" x2="12" y2="12"></line>
        <line x1="12" y1="16" x2="12" y2="16"></line>
      </svg>
      <h3 style="color:#ff4444">${escapeHtml(title)}</h3>
      <p>${escapeHtml(message)}</p>
      <button type="button" class="btn-hero btn-white retry-btn" style="margin-top:20px;">Try Again</button>
      ${secondaryHtml}
    </div>`;
}

function bindRetry(container, fn) {
  const btn = container?.querySelector?.(".retry-btn");
  if (btn && fn) btn.onclick = fn;
}

function renderAllRows(allResults) {
  const main = document.getElementById("main-rows");
  main.innerHTML = "";

  // Tier 1: chart rows share one global set so the top of the page has no
  // duplicates. Tier 2: /discover/ genre rows dedupe only within themselves,
  // so a genre row can still surface a title already shown in a chart row.
  // Movie and TV ids share a numeric space, so key by type AND id.
  const chartSeenIds = new Set();
  allResults.forEach((r) => {
    if (r.status !== "fulfilled") return;
    const { cfg, items } = r.value;
    const seenIds = cfg.endpoint.includes("/discover/")
      ? new Set()
      : chartSeenIds;
    const unique = items.filter((item) => {
      const key = `${item.type}_${item.id}`;
      if (seenIds.has(key)) return false;
      seenIds.add(key);
      return true;
    });
    if (!unique.length) return;
    const row = makeRow(cfg, unique);
    main.appendChild(row);
    setTimeout(() => {
      const track = row.querySelector(".slider-track");
      if (track) updateTrackEdges(track);
    }, 200);
  });
}

function updateTrackEdges(track) {
  const cards = Array.from(track.querySelectorAll(".card")).filter(
    (card) => !card.classList.contains("tab-hidden"),
  );
  const trackRect = track.getBoundingClientRect();

  // Read all geometry first, then mutate classes in a second pass so the
  // browser only recalculates layout once per row.
  const rects = cards.map((card) => card.getBoundingClientRect());

  let first = null;
  let last = null;
  cards.forEach((card, i) => {
    card.classList.remove("is-at-start", "is-at-end");
    const rect = rects[i];
    if (rect.right > trackRect.left + 20 && rect.left < trackRect.right - 20) {
      if (!first) first = card;
      last = card;
    }
  });

  if (first) first.classList.add("is-at-start");
  if (last) last.classList.add("is-at-end");
}

function applyTabFilterToRow(row, page = appState.page) {
  if (!row || row.dataset.type !== "all") return;
  const expected = heroTypeForPage(page);
  let visible = 0;
  row.querySelectorAll(".card").forEach((card) => {
    const show =
      !expected ||
      !card.dataset.mediaType ||
      card.dataset.mediaType === expected;
    card.classList.toggle("tab-hidden", !show);
    if (show) visible++;
  });
  row.classList.toggle("hidden", Boolean(expected) && visible === 0);
  const track = row.querySelector(".slider-track");
  if (track) updateTrackEdges(track);
}

function makeRow(cfg, items) {
  const sec = document.createElement("section");
  sec.className = "content-row";
  sec.dataset.type = cfg.mediaType;
  sec.dataset.rowid = cfg.id;

  // Only /discover/ rows have a real full-list page behind "Explore All".
  const genreMatch = cfg.endpoint && cfg.endpoint.match(/with_genres=(\d+)/);
  const seeAllGenre = genreMatch ? genreMatch[1] : null;
  const seeAllName = cfg.id === "anime-tv" ? "Anime" : cfg.title;
  const seeAllHtml = seeAllGenre
    ? `<span class="see-all" role="button" tabindex="0" data-genre="${seeAllGenre}" data-genre-name="${escapeHtml(seeAllName)}" aria-label="Explore all ${escapeHtml(seeAllName)}">Explore All <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"></polyline></svg></span>`
    : "";
  sec.innerHTML = `
        <div class="row-head">
            <h2>${cfg.title}</h2>
            ${seeAllHtml}
        </div>
        <div class="slider-wrap">
            <button class="slide-arrow l" aria-label="Left">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="15 18 9 12 15 6"></polyline>
                </svg>
            </button>
            <div class="slider-track"></div>
            <button class="slide-arrow r" aria-label="Right">
                <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
                    <polyline points="9 18 15 12 9 6"></polyline>
                </svg>
            </button>
        </div>`;
  const track = sec.querySelector(".slider-track");
  const cardOptions = { canRemoveFromContinue: cfg.id === "continue" };
  items.forEach((item, idx) =>
    track.appendChild(makeCard(item, cfg.badge, idx, cardOptions)),
  );
  applyTabFilterToRow(sec);
  sec.querySelector(".slide-arrow.l").onclick = () =>
    track.scrollBy({ left: -track.clientWidth * 0.82, behavior: "smooth" });
  sec.querySelector(".slide-arrow.r").onclick = () =>
    track.scrollBy({ left: track.clientWidth * 0.82, behavior: "smooth" });

  const seeAll = sec.querySelector(".see-all");
  if (seeAll) {
    seeAll.onclick = () =>
      applyFilter(seeAll.dataset.genre, seeAll.dataset.genreName);
    makeInteractive(seeAll);
  }

  let scrollTimeout;
  track.addEventListener(
    "scroll",
    () => {
      clearTimeout(scrollTimeout);
      scrollTimeout = setTimeout(() => updateTrackEdges(track), 50);
    },
    { passive: true },
  );

  return sec;
}

const CARD_ICONS = {
  plus:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>',
  check:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>',
  remove:
    '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>',
};

// One entry per card keeps the item out of hundreds of per-node listeners.
// All card clicks/keys are handled by the two document listeners below.
const cardItems = new WeakMap();

function wireCardDelegation() {
  document.addEventListener("click", (e) => {
    const card = e.target.closest && e.target.closest(".card");
    if (!card) return;
    const data = cardItems.get(card);
    if (!data) return;

    const { item } = data;
    const button = e.target.closest && e.target.closest("[data-do]");
    if (button && card.contains(button)) {
      const action = button.dataset.do;
      if (action === "play") {
        playContent(item);
      } else if (action === "list") {
        toggleMyList(item);
        const nowInList = isInMyList(item.id, item.type);
        button.innerHTML = nowInList ? CARD_ICONS.check : CARD_ICONS.plus;
        button.title = nowInList ? "Remove from List" : "Add to My List";
        button.setAttribute("aria-label", button.title);
        button.classList.toggle("in-list", nowInList);
        if (!nowInList && appState.page === "mylist") showMyList();
      } else if (action === "remove-continue") {
        removeFromContinueWatching(item);
      } else if (action === "info") {
        openDetail(item, true, card);
      }
      return;
    }
    openDetail(item, true, card);
  });

  document.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const target = e.target;
    if (target.closest && target.closest("[data-do]")) return;
    const card = target.closest && target.closest(".card");
    if (!card) return;
    const data = cardItems.get(card);
    if (!data) return;
    e.preventDefault();
    openDetail(data.item, true, card);
  });
}

function makeCard(item, badgeType, idx, options = {}) {
  const card = document.createElement("div");
  card.className = "card";
  card.dataset.mediaType = item.type;
  card.style.animationDelay = `${(idx % 20) * 0.05}s`;
  card.tabIndex = 0;
  card.setAttribute("role", "button");
  card.setAttribute("aria-label", `View details for ${item.title}`);

  if (item.poster) {
    const img = document.createElement("img");
    img.loading = "lazy";
    img.alt = item.title;
    img.src = item.poster;
    img.onerror = () => {
      img.remove();
      card.classList.add("no-img");
      card.textContent = item.title;
      restingTitle?.remove();
    };
    card.appendChild(img);

    // Textless TMDB artwork otherwise looks like a strip of stock photos.
    const restingTitle = document.createElement("div");
    restingTitle.className = "card-resting-title";
    restingTitle.textContent = item.title;
    card.appendChild(restingTitle);
  } else {
    card.classList.add("no-img");
    card.textContent = item.title;
  }

  if (badgeType === "top10" && idx < 10) {
    const b = document.createElement("div");
    b.className = "top-badge";
    b.textContent = `TOP ${idx + 1}`;
    card.appendChild(b);
  } else if (badgeType === "new") {
    const b = document.createElement("div");
    b.className = "new-badge";
    b.textContent = "New";
    card.appendChild(b);
  }

  const prog = getProgress(item.id, item.type);
  if (prog && prog.progress > 2) {
    const bar = document.createElement("div");
    bar.className = "card-progress";
    const fill = document.createElement("div");
    fill.className = "card-progress-fill";
    fill.style.width = Math.min(prog.progress, 100) + "%";
    bar.appendChild(fill);
    card.appendChild(bar);
  }

  const resume = resumeDescriptor(item);
  const genres = genreNames(item.genreIds).slice(0, 3).join(" · ");
  const panel = document.createElement("div");
  panel.className = "card-panel";
  const inList = isInMyList(item.id, item.type);
  const removeContinueButton = options.canRemoveFromContinue
    ? `<button class="card-circle card-remove-btn" data-do="remove-continue" title="Remove from Continue Watching" aria-label="Remove from Continue Watching">${CARD_ICONS.remove}</button>`
    : "";
  panel.innerHTML = `
        <div class="card-btns">
            <button class="card-circle play-c" data-do="play" title="Play" aria-label="Play">
                <svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor"><path d="M6 4l15 8-15 8z"/></svg>
            </button>
            <button class="card-circle ${inList ? "in-list" : ""}" data-do="list" title="${inList ? "Remove from List" : "Add to My List"}" aria-label="${inList ? "Remove from List" : "Add to My List"}">${inList ? CARD_ICONS.check : CARD_ICONS.plus}</button>
            ${removeContinueButton}
            <button class="card-circle card-info-btn" data-do="info" title="More Info" aria-label="More Info">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
        </div>
        ${(() => {
          const match = computeMatch(item);
          return match ? `<div class="card-match">${match}% Match</div>` : "";
        })()}
        ${isUnreleased(item)
          ? `<span class="card-new card-unreleased">Unreleased</span>`
          : item.type === "movie" && isRecent(item.date, 14)
          ? `<span class="card-new">Recently Added</span>`
          : ""}
        ${item.rating ? `<div class="card-rating">★ ${escapeHtml(item.rating)}</div>` : ""}
        <div class="card-name">${escapeHtml(item.title)}</div>
        ${resume ? `<div class="card-resume">${escapeHtml(resume.label)}</div>` : ""}
        ${genres ? `<div class="card-tags">${escapeHtml(genres)}</div>` : ""}`;
  card.appendChild(panel);
  cardItems.set(card, { item, options });
  return card;
}

function heroTypeForPage(page) {
  if (page === "movies") return "movie";
  if (page === "tv") return "tv";
  return null;
}

function removeHeroFromRows() {
  const hero = appState.hero;
  if (!hero) return;
  document.querySelectorAll(".card").forEach((card) => {
    const data = cardItems.get(card);
    if (!data) return;
    if (
      String(data.item.id) === String(hero.id) &&
      data.item.type === hero.type
    )
      card.remove();
  });
}

async function setHero(item, fromTaste, requestId) {
  if (!item || requestId !== appState.heroRequest) return;
  appState.hero = item;
  appState.hero.fromTaste = fromTaste;
  renderHero();
  removeHeroFromRows();
  await enrichHeroItem(item, requestId);
}

async function enrichHeroItem(item, requestId) {
  if (!item || item.logoFetched) return;
  item.logoFetched = true;
  try {
    const data = await tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA);
    if (appState.hero !== item || requestId !== appState.heroRequest) return;
    item.titleLogo = pickTitleLogo(data);
    item.certification = pickCertification(data, item.type);
    item.trailerKey = pickTrailer(data);
    item.releaseInfo = pickReleaseInfo(data, item.type);
    item.releaseStatus = data.status || item.releaseStatus;
    item.voteCount = Number(data.vote_count) || item.voteCount || 0;
    renderHero();
  } catch (_) {}
}

async function pickHero(pageType = appState.page) {
  const requestId = ++appState.heroRequest;
  const heroType = heroTypeForPage(pageType);
  const matchesType = (item) => !heroType || item.type === heroType;

  const taste = getTasteProfile();
  if (taste.hasTaste && taste.topGenres.length) {
    try {
      const items = await fetchTasteCandidates();
      if (requestId !== appState.heroRequest) return;
      const ok = items
        .filter(
          (item) =>
            item.backdrop && item.desc && matchesType(item) && computeMatch(item),
        )
        .sort((a, b) => computeMatch(b) - computeMatch(a));
      const pool = ok.filter((item) => !isUnreleased(item));
      const use = pool.length ? pool : ok;
      if (use.length) {
        return setHero(
          use[Math.floor(Math.random() * Math.min(use.length, 5))],
          true,
          requestId,
        );
      }
    } catch (_) {}
  }
  return pickTrendingHero(heroType, requestId);
}

async function pickTrendingHero(heroType = null, requestId = appState.heroRequest) {
  const use = (data) => {
    const all = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.backdrop && i.desc);
    const typed = all.filter((i) => !heroType || i.type === heroType);
    const pool = typed.filter((item) => !isUnreleased(item));
    const list = pool.length ? pool : typed.length ? typed : all;
    if (!list.length) return;
    return setHero(
      list[Math.floor(Math.random() * Math.min(list.length, 6))],
      false,
      requestId,
    );
  };
  if (appState.trending) return use(appState.trending);
  return tmdb("/trending/all/week").then(use).catch(() => {});
}

function renderHero() {
  if (!appState.hero) return;
  clearHeroSkeleton();
  const hero = appState.hero;
  document.getElementById("hero").style.backgroundImage =
    `url(${hero.backdropOriginal || hero.backdrop})`;

  const titleEl = document.getElementById("hero-title");
  const logoEl = document.getElementById("hero-logo");
  titleEl.textContent = hero.title;
  if (logoEl) {
    if (hero.titleLogo) {
      logoEl.src = hero.titleLogo;
      logoEl.alt = hero.title;
      logoEl.style.display = "block";
      titleEl.style.display = "none";
    } else {
      logoEl.removeAttribute("src");
      logoEl.style.display = "none";
      titleEl.style.display = "";
    }
  }

  document.getElementById("hero-overview").textContent = hero.desc;
  document.getElementById("hero-type-text").textContent =
    hero.type === "tv" ? "S E R I E S" : "F I L M";

  // The right-hand pill is a maturity rating, not a duplicate of the year.
  const heroAge = document.getElementById("hero-age");
  if (heroAge) {
    const ageText =
      hero.certification || (hero.type === "tv" ? "TV" : "Film");
    const ageLabel = heroAge.querySelector(".age-text");
    if (ageLabel) ageLabel.textContent = ageText;
    heroAge.setAttribute("aria-label", `Rated ${ageText}`);
  }

  const meta = document.getElementById("hero-metadata");
  meta.innerHTML = "";
  const heroMatch = computeMatch(appState.hero);
  if (heroMatch) {
    const ms = document.createElement("span");
    ms.className = "match-score";
    ms.textContent = `${heroMatch}% Match`;
    meta.appendChild(ms);
  }
  if (appState.hero.rating) {
    const rating = document.createElement("span");
    rating.className = "hero-rating";
    rating.textContent = `★ ${appState.hero.rating}/10`;
    meta.appendChild(rating);
  }
  if (appState.hero.year) {
    const y = document.createElement("span");
    y.className = "meta-year";
    y.textContent = appState.hero.year;
    meta.appendChild(y);
  }
  const mb = document.createElement("span");
  mb.className = "meta-badge";
  mb.textContent = "HD";
  meta.appendChild(mb);

  const newBadge = document.createElement("span");
  newBadge.className = "meta-new-badge";
  newBadge.style.display = "none";
  meta.appendChild(newBadge);

  const showNewBadge = (text) => {
    newBadge.textContent = text;
    newBadge.style.display = "";
  };

  if (appState.hero.type === "movie" && appState.hero.date && isRecent(appState.hero.date, 14)) {
    appState.hero._newBadge = "Recently Added";
    showNewBadge(appState.hero._newBadge);
  } else if (appState.hero.type === "tv") {
    if (appState.hero._newBadge) showNewBadge(appState.hero._newBadge);
    if (!appState.hero._tvBadgeChecked) {
      appState.hero._tvBadgeChecked = true;
      const thisHero = appState.hero;
      tmdb(`/tv/${appState.hero.id}`, DETAIL_EXTRA)
        .then((det) => {
          if (appState.hero !== thisHero) return;
          if (!thisHero.titleLogo) thisHero.titleLogo = pickTitleLogo(det);
          if (!thisHero.certification)
            thisHero.certification = pickCertification(det, "tv");
          if (!thisHero.trailerKey) thisHero.trailerKey = pickTrailer(det);
          if (det.status) thisHero.releaseStatus = det.status;
          if (!thisHero.voteCount)
            thisHero.voteCount = Number(det.vote_count) || 0;
          renderHero();
          const latestSeason = (det.seasons || [])
            .filter((s) => s.season_number > 0 && s.air_date)
            .sort((a, b) => b.air_date.localeCompare(a.air_date))[0];
          if (latestSeason && isRecent(latestSeason.air_date, 14)) {
            appState.hero._newBadge = "New Season";
            showNewBadge(appState.hero._newBadge);
            return;
          }
          const lastEp = det.last_episode_to_air;
          if (lastEp && lastEp.air_date && isRecent(lastEp.air_date, 14)) {
            appState.hero._newBadge = "New Episode";
            showNewBadge(appState.hero._newBadge);
          }
        })
        .catch(() => {});
    }
  }

  const pickLabel = document.getElementById("hero-pick-label");
  if (pickLabel) {
    if (appState.hero.fromTaste && heroMatch) {
      pickLabel.textContent = "We think you’ll love this!";
      pickLabel.classList.remove("hidden");
    } else {
      pickLabel.textContent = "";
      pickLabel.classList.add("hidden");
    }
  }

  const playBtn = document.getElementById("hero-play-btn");
  if (playBtn) {
    const needsTrailer = heroNeedsTrailer(hero);
    const useTrailer = needsTrailer && hero.trailerKey;
    const resume = useTrailer ? null : resumeDescriptor(hero);
    const label = playBtn.querySelector("span");
    if (label)
      label.textContent = useTrailer
        ? "Play Trailer"
        : resume
        ? resume.label
        : "Play";
    playBtn.style.display = needsTrailer && !hero.trailerKey ? "none" : "";
    playBtn.onclick = useTrailer
      ? () => openTrailer(hero.trailerKey)
      : () => playContent(hero, resume?.season, resume?.episode);
  }
  document.getElementById("hero-info-btn").onclick = (e) =>
    openDetail(hero, true, e.currentTarget);
}

function syncDetailTitle(item) {
  const titleEl = document.getElementById("detail-title");
  const logoEl = document.getElementById("detail-logo");
  if (!titleEl) return;
  titleEl.textContent = item.title;
  if (!logoEl) return;
  if (item.titleLogo) {
    logoEl.src = item.titleLogo;
    logoEl.alt = item.title;
    logoEl.style.display = "block";
    titleEl.style.display = "none";
  } else {
    logoEl.removeAttribute("src");
    logoEl.style.display = "none";
    titleEl.style.display = "";
  }
}

function setupDetailPlayBtn(item, details) {
  const pb = document.getElementById("detail-play-btn");
  if (!pb) return;
  const pr = getProgress(item.id, item.type);
  const resume = resumeDescriptor(item);
  const availability = playbackStatus(item);
  if (NOT_PLAYABLE.includes(availability)) {
    const span = pb.querySelector("span");
    if (item.trailerKey) {
      span.textContent = "Play Trailer";
      pb.onclick = () => openTrailer(item.trailerKey);
    } else {
      span.textContent = availability === "unreleased" ? "Unreleased" : "Not Available";
      pb.onclick = () => showToast(unavailableMessage(item));
    }
  } else if (item.type === "tv" && pr && pr.season && pr.episode) {
    const finished = (pr.progress || 0) >= 95;
    const seasons = (details && details.seasons ? details.seasons : [])
      .filter((season) => season.season_number > 0 && season.episode_count > 0)
      .sort((a, b) => a.season_number - b.season_number);
    const currentSeason = seasons.find(
      (season) => Number(season.season_number) === Number(pr.season),
    );
    let next = null;
    if (finished) {
      if (!currentSeason || Number(pr.episode) < currentSeason.episode_count) {
        next = { season: pr.season, episode: Number(pr.episode) + 1 };
      } else {
        const nextSeason = seasons.find(
          (season) => season.season_number > Number(pr.season),
        );
        if (nextSeason) next = { season: nextSeason.season_number, episode: 1 };
      }
    }
    pb.querySelector("span").textContent = finished
      ? next
        ? `Next: S${next.season}:E${next.episode}`
        : "Play"
      : resume
      ? resume.label
      : "Play";
    pb.onclick = () =>
      playContent(
        item,
        finished ? (next ? next.season : undefined) : pr.season,
        finished ? (next ? next.episode : undefined) : pr.episode,
      );
  } else if (resume) {
    pb.querySelector("span").textContent = resume.label;
    pb.onclick = () => playContent(item);
  } else {
    pb.querySelector("span").textContent = "Play";
    pb.onclick = () => playContent(item);
  }
}

function syncDetailUnreleased(item, status) {
  const meta = document.getElementById("detail-meta");
  const note = document.getElementById("detail-note");
  if (status) item.releaseStatus = status;
  const availability = playbackStatus(item);
  const flagged = NOT_PLAYABLE.includes(availability);

  if (!flagged) {
    const oldBadge = document.getElementById("detail-unreleased-badge");
    if (oldBadge) oldBadge.remove();
    if (note) {
      note.textContent = "";
      note.classList.remove("active");
    }
    return;
  }

  const badgeLabels = {
    unreleased: "Unreleased",
    premiere: "Premiere Only",
    theatrical: "In Theaters",
  };
  if (meta && !document.getElementById("detail-unreleased-badge")) {
    const ub = document.createElement("span");
    ub.className = "badge badge-unreleased";
    ub.id = "detail-unreleased-badge";
    ub.textContent = badgeLabels[availability];
    meta.appendChild(ub);
  } else if (meta) {
    const badge = document.getElementById("detail-unreleased-badge");
    if (badge) badge.textContent = badgeLabels[availability];
  }
  if (note) {
    note.textContent = unavailableMessage(item);
    note.classList.add("active");
  }
}

async function openDetail(item, updateUrl = true, focusEl = null) {
  if (!item) return;
  const requestId = ++uiState.detailRequest;
  if (uiState.detailSwitchTimer) {
    clearTimeout(uiState.detailSwitchTimer);
    uiState.detailSwitchTimer = null;
  }
  rememberReturnFocus("detailReturnFocus", focusEl);
  appState.detailItem = item;
  appState.detailSeason = null;
  setDocumentTitle(item.year ? `${item.title} (${item.year})` : item.title);

  if (updateUrl) {
    history.pushState(
      { isDetail: true, type: item.type, id: item.id },
      "",
      `#browse/${item.type}/${item.id}`,
    );
  }

  const ov = document.getElementById("detail-overlay");

  document.getElementById("detail-hero").style.backgroundImage = item.backdrop
    ? `url(${item.backdrop})`
    : "none";
  syncDetailTitle(item);
  document.getElementById("detail-overview").textContent = item.desc;

  const meta = document.getElementById("detail-meta");
  meta.innerHTML = "";
  const itemMatch = computeMatch(item);
  if (itemMatch) {
    const s = document.createElement("span");
    s.className = "match";
    s.textContent = `${itemMatch}% Match`;
    meta.appendChild(s);
  }
  if (item.rating) {
    const s = document.createElement("span");
    s.className = "detail-rating";
    s.textContent = `★ ${item.rating}/10`;
    meta.appendChild(s);
  }
  if (item.year) {
    const s = document.createElement("span");
    s.className = "year";
    s.textContent = item.year;
    meta.appendChild(s);
  }
  const b = document.createElement("span");
  b.className = "badge";
  b.textContent = item.type === "tv" ? "Series" : "Movie";
  meta.appendChild(b);
  const hd = document.createElement("span");
  hd.className = "badge";
  hd.textContent = "HD";
  meta.appendChild(hd);
  syncDetailUnreleased(item, null);

  const trailerBtn = document.getElementById("detail-trailer-btn");
  if (trailerBtn) {
    trailerBtn.style.display = "none";
    trailerBtn.onclick = null;
  }

  document.getElementById("detail-genre-line").innerHTML = genreNames(
    item.genreIds,
  ).length
    ? `<span>Genres:</span> ${genreNames(item.genreIds).join(", ")}`
    : "";

  setupDetailPlayBtn(item);
  syncListBtn(item);
  syncRatingBtn(item);

  document.getElementById("episodes-section").classList.remove("active");
  document.getElementById("detail-cast-line").innerHTML = "";
  renderSimilarSkeleton();
  document.getElementById("about-title").textContent = item.title;
  document.getElementById("about-details").innerHTML = "";

  ov.classList.add("active");
  document.body.style.overflow = "hidden";
  ov.scrollTop = 0;

  try {
    const [det, cred, sim, videos] = await Promise.all([
      tmdb(`/${item.type}/${item.id}`, DETAIL_EXTRA),
      tmdb(`/${item.type}/${item.id}/credits`),
      tmdb(`/${item.type}/${item.id}/similar`),
      tmdb(`/${item.type}/${item.id}/videos`).catch(() => ({ results: [] })),
    ]);
    if (requestId !== uiState.detailRequest || appState.detailItem !== item)
      return;

    item.titleLogo = pickTitleLogo(det);
    item.certification = pickCertification(det, item.type);
    item.releaseInfo = pickReleaseInfo(det, item.type);
    syncDetailTitle(item);

    if (det.overview) {
      item.desc = det.overview;
      document.getElementById("detail-overview").textContent = det.overview;
    }
    if (det.genres) {
      item.genreIds = det.genres.map((g) => g.id);
      document.getElementById("detail-genre-line").innerHTML =
        `<span>Genres:</span> ${det.genres.map((g) => g.name).join(", ")}`;
    }

    const cast = (cred.cast || []).slice(0, 8);
    if (cast.length)
      document.getElementById("detail-cast-line").innerHTML =
        `<span>Cast:</span> ${cast.map((c) => c.name).join(", ")}`;

    const abt = document.getElementById("about-details");
    const rows = [];
    if (cast.length)
      rows.push(
        `<div class="about-row"><strong>Cast:</strong> ${cast.map((c) => c.name).join(", ")}</div>`,
      );
    if (det.genres)
      rows.push(
        `<div class="about-row"><strong>Genres:</strong> ${det.genres.map((g) => g.name).join(", ")}</div>`,
      );
    if (det.status)
      rows.push(
        `<div class="about-row"><strong>Status:</strong> ${det.status}</div>`,
      );
    if (det.runtime)
      rows.push(
        `<div class="about-row"><strong>Runtime:</strong> ${det.runtime} min</div>`,
      );
    if (det.vote_average)
      rows.push(
        `<div class="about-row"><strong>Rating:</strong> ${det.vote_average.toFixed(1)}/10</div>`,
      );
    const detailMatch = computeMatch(item);
    if (detailMatch)
      rows.push(
        `<div class="about-row"><strong>Your match:</strong> ${detailMatch}%</div>`,
      );
    abt.innerHTML = rows.join("");

    const trailerKey = pickTrailer(videos);
    item.trailerKey = trailerKey || item.trailerKey || null;
    item.voteCount = Number(det.vote_count) || item.voteCount || 0;
    if (trailerKey && trailerBtn) {
      trailerBtn.style.display = "";
      trailerBtn.onclick = (e) => {
        e.stopPropagation();
        openTrailer(trailerKey);
      };
    }

    item.date = det.release_date || det.first_air_date || item.date;
    syncDetailUnreleased(item, det.status);
    setupDetailPlayBtn(item, det);

    if (item.type === "tv" && det.seasons) {
      const seasons = det.seasons.filter((s) => s.season_number > 0);
      if (seasons.length) {
        meta.querySelector(".badge").textContent =
          `${seasons.length} Season${seasons.length > 1 ? "s" : ""}`;
        const pick = document.getElementById("season-picker");
        pick.innerHTML = seasons
          .map(
            (s) =>
              `<option value="${s.season_number}">Season ${s.season_number}</option>`,
          )
          .join("");
        const sp = getProgress(item.id, "tv");
        if (sp && sp.season) pick.value = sp.season;
        const selectedSeason = Number(pick.value);
        appState.detailSeason = selectedSeason;
        pick.onchange = () => {
          const season = Number(pick.value);
          if (uiState.detailSwitchTimer) clearTimeout(uiState.detailSwitchTimer);
          // Coalesce rapid season changes; only the last selection renders.
          uiState.detailSwitchTimer = setTimeout(() => {
            uiState.detailSwitchTimer = null;
            if (appState.detailItem !== item) return;
            appState.detailSeason = season;
            fetchEps(item.id, season);
          }, 0);
        };
        await fetchEps(item.id, selectedSeason);
        if (
          requestId !== uiState.detailRequest ||
          appState.detailItem !== item ||
          appState.detailSeason !== selectedSeason
        )
          return;
        document.getElementById("episodes-section").classList.add("active");
      }
    }

    const sims = (sim.results || [])
      .slice(0, 9)
      .map((r) => norm(r, item.type))
      .filter(Boolean);
    const sg = document.getElementById("similar-grid");
    sg.innerHTML = "";
    sims.forEach((si) => {
      const sc = document.createElement("div");
      sc.className = "sim-card";
      sc.tabIndex = 0;
      sc.setAttribute("role", "button");
      sc.setAttribute("aria-label", `View details for ${escapeHtml(si.title)}`);
      sc.onkeydown = (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          sc.click();
        }
      };
      sc.innerHTML = `
                <img class="sim-card-img" src="${escapeHtml(si.backdrop || si.poster || "")}" alt="${escapeHtml(si.title)}" loading="lazy"
                     onerror="this.style.background='#333'">
                <div class="sim-card-body">
                    <div class="sim-card-head">
                        ${(() => {
                          const match = computeMatch(si);
                          return match ? `<span class="sim-match">${match}%</span>` : "<span></span>";
                        })()}
                        ${si.rating ? `<span class="sim-rating">★ ${si.rating}</span>` : ""}
                        ${si.year ? `<span class="sim-year">${escapeHtml(si.year)}</span>` : ""}
                    </div>
                    <div class="sim-card-title">${escapeHtml(si.title)}</div>
                    <div class="sim-card-desc">${escapeHtml(si.desc)}</div>
                </div>`;
      sc.onclick = () => {
        closeDetail();
        setTimeout(() => openDetail(si), 350);
      };
      sg.appendChild(sc);
    });
  } catch (e) {
    if (requestId !== uiState.detailRequest || appState.detailItem !== item)
      return;
    console.warn("Detail", e);
    const castLine = document.getElementById("detail-cast-line");
    if (castLine) castLine.innerHTML = "";
    const sg = document.getElementById("similar-grid");
    if (sg) {
      sg.innerHTML = errorMarkup(
        "Couldn't load details",
        "Some details didn't load. Try again.",
        '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="closeDetail()">Go Back</button>',
        true,
      );
      bindRetry(sg, () => openDetail(item, false));
    }
  }
}

function closeDetail(updateUrl = true) {
  if (uiState.detailSwitchTimer) {
    clearTimeout(uiState.detailSwitchTimer);
    uiState.detailSwitchTimer = null;
  }
  // Invalidate any in-flight detail/episode fetch before tearing down state.
  uiState.detailRequest++;
  document.getElementById("detail-overlay").classList.remove("active");
  syncBodyScrollLock();
  appState.detailItem = null;
  appState.detailSeason = null;
  restoreReturnFocus("detailReturnFocus");
  setPageTitle();

  if (updateUrl) {
    if (appState.page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", "#" + appState.page);
    }
  }
}

function syncListBtn(item) {
  const btn = document.getElementById("detail-list-btn");
  const yes = isInMyList(item.id, item.type);
  btn.classList.toggle("in-list", yes);
  btn.title = yes ? "Remove from List" : "Add to My List";
  btn.onclick = () => {
    toggleMyList(item);
    syncListBtn(item);
    if (appState.page === "mylist") showMyList();
  };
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

async function fetchTasteCandidates() {
  const taste = getTasteProfile();
  if (!taste.hasTaste || !taste.topGenres.length) return [];
  if (tasteState.candidatesCache) return tasteState.candidatesCache;

  const types = taste.topTypes.length ? taste.topTypes : ["movie", "tv"];
  const batches = await Promise.all(
    types.map((type) =>
      tmdb(`/discover/${type}`, {
        with_genres: taste.topGenres.join("|"),
        sort_by: "popularity.desc",
        "vote_count.gte": 50,
      }).then((data) =>
        (data.results || [])
          .map((result) => norm(result, type))
          .filter(Boolean),
      ),
    ),
  );

  const seen = new Set();
  tasteState.candidatesCache = batches.flat().filter((item) => {
    const key = `${item.type}:${item.id}`;
    if (taste.seenIds.has(key) || seen.has(key) || !item.poster) return false;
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
  if (!taste.hasTaste || !(item.genreIds || []).length) return null;

  let contribution = 0;
  let positiveHits = 0;
  let negativeHits = 0;

  item.genreIds.forEach((id) => {
    const score = taste.genreScores.get(id) || 0;
    contribution += score;
    if (score > 0) positiveHits += 1;
    if (score < 0) negativeHits += Math.abs(score);
  });

  // Only give a personalized match when this title touches at least one positive taste tag.
  if (!positiveHits) return null;

  const typeBonus = taste.topTypes.includes(item.type) ? 8 : 0;
  const ratingAdjustment = item.rating ? (Number(item.rating) - 6) * 2 : 0;
  const score = Math.round(
    42 + contribution * 10 + positiveHits * 6 + typeBonus + ratingAdjustment - negativeHits * 12,
  );
  return Math.max(5, Math.min(99, score));
}

function closeRatingMenu() {
  document.getElementById("detail-rating-control")?.classList.remove("open");
}

function syncRatingBtn(item) {
  const btn = document.getElementById("detail-like-btn");
  const control = document.getElementById("detail-rating-control");
  const menu = document.getElementById("detail-rating-menu");
  const ratingChoice = getRating(item.id, item.type);

  btn.classList.toggle("disliked", ratingChoice === "dislike");
  btn.classList.toggle("liked", ratingChoice === "like");
  btn.classList.toggle("loved", ratingChoice === "love");
  btn.title = ratingChoice ? `Rated: ${ratingChoice}` : "Rate";
  btn.setAttribute(
    "aria-label",
    ratingChoice ? `Rated ${ratingChoice}. Change rating` : "Rate",
  );

  btn.onclick = (e) => {
    e.stopPropagation();
    control.classList.toggle("open");
  };

  menu.querySelectorAll("[data-rating]").forEach((choice) => {
    const choiceValue = choice.dataset.rating;
    choice.classList.toggle("active", choiceValue === ratingChoice);
    choice.onclick = (e) => {
      e.stopPropagation();
      if (choiceValue === ratingChoice) {
        clearItemRating(item);
      } else {
        setItemRating(item, choiceValue);
      }
      closeRatingMenu();
      syncRatingBtn(item);
    };
  });
}

function playCurrentDetailEpisode(season, episode) {
  if (!appState.detailItem) return;
  playContent(appState.detailItem, season, episode);
}

async function fetchEps(tvId, sNum) {
  const requestedDetail = appState.detailItem;
  const requestId = ++uiState.episodeRequest;
  const list = document.getElementById("episodes-list");
  renderEpisodesSkeleton();
  const stale = () =>
    requestId !== uiState.episodeRequest ||
    appState.detailItem !== requestedDetail ||
    appState.detailSeason !== sNum;
  try {
    const d = await tmdb(`/tv/${tvId}/season/${sNum}`);
    if (stale()) return;
    const eps = d.episodes || [];
    if (!eps.length) {
      list.innerHTML =
        '<div class="empty-state"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No episodes</h3><p>Episodes for this season are not available yet.</p><button class="btn-hero btn-gray" style="margin-top: 20px;" onclick="closeDetail()">Go Back</button></div>';
      return;
    }
    list.innerHTML = eps
      .map((ep) => {
        const still = ep.still_path ? `${IMG}/w300${ep.still_path}` : "";
        const rt = ep.runtime ? `${ep.runtime}m` : "";
        const showPr = getProgress(tvId, "tv");
        const exactPr = getProgress(tvId, "tv", sNum, ep.episode_number);
        const epPr =
          exactPr ||
          (showPr &&
          Number(showPr.season) === Number(sNum) &&
          Number(showPr.episode) === Number(ep.episode_number)
            ? showPr
            : null);
        const pct = epPr ? Math.min(100, epPr.progress || 0) : 0;
        const isDone = pct >= 95;
        const isCurrent = !isDone && pct > 0;
        return `
                <div class="ep-card${isDone ? " watched" : ""}${isCurrent ? " current" : ""}" tabindex="0" role="button" aria-label="${isCurrent ? `Resume S${sNum}:E${ep.episode_number}: ` : `Play episode ${ep.episode_number}: `}${escapeHtml(ep.name) || "Episode " + ep.episode_number}" onkeydown="if(event.key==='Enter'||event.key===' ') { event.preventDefault(); this.click(); }" onclick="playCurrentDetailEpisode(${sNum},${ep.episode_number})">
                    <div class="ep-index">${ep.episode_number}</div>
                    <div class="ep-thumb" style="background-image:url(${escapeHtml(still)})">
                        <div class="ep-play-overlay"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></div>
                    </div>
                    <div class="ep-info">
                        <div class="ep-info-top">
                            <span class="ep-name">${escapeHtml(ep.name) || "Episode " + ep.episode_number}</span>
                            ${isDone ? '<span class="ep-done" aria-label="Watched">✓</span>' : isCurrent ? `<span class="ep-resume" title="Resume S${sNum}:E${ep.episode_number}">Resume S${sNum}:E${ep.episode_number}</span>` : ""}
                            <span class="ep-len">${escapeHtml(rt)}</span>
                        </div>
                        <div class="ep-synopsis">${escapeHtml(ep.overview || "")}</div>
                    </div>
                    ${
                      pct > 0 && !isDone
                        ? `<div class="ep-progress"><div style="width:${pct}%"></div></div>`
                        : ""
                    }
                </div>`;
      })
      .join("");
  } catch (e) {
    if (stale()) return;
    list.innerHTML = errorMarkup(
      "Failed to load episodes",
      "We couldn't reach this season. Try again.",
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="closeDetail()">Go Back</button>',
      true,
    );
    bindRetry(list, () => fetchEps(tvId, sNum));
  }
}

function getResumePosition(id, type, season, episode) {
  const exact =
    type === "tv" ? getProgress(id, type, season, episode) : getProgress(id, type);
  const pr = exact || (type === "tv" ? getProgress(id, type) : null);
  if (!pr || !(pr.currentTime > 5) || (pr.progress || 0) >= 95) return 0;
  if (type === "tv" && !exact) {
    // Show-level entry only counts if it points at this same episode
    if (Number(pr.season) !== Number(season) || Number(pr.episode) !== Number(episode))
      return 0;
  }
  return pr.currentTime;
}

function playContent(item, season, episode, updateUrl = true) {
  if (!item) return;
  if (NOT_PLAYABLE.includes(playbackStatus(item))) {
    warnUnreleased(item);
    return;
  }
  saveHistory(item);

  destroyPlayerFrame();

  if (item.type === "tv" && !season && !episode) {
    const pr = getProgress(item.id, "tv");
    if (pr && pr.season && pr.episode) {
      season = pr.season;
      episode = pr.episode;
    }
  }

  const s = season || 1;
  const e = episode || 1;

  const resumeAt = getResumePosition(item.id, item.type, s, e);
  const provider =
    PROVIDERS[playerState.source] || PROVIDERS.vidlink || PROVIDERS.vidy;
  const url = provider.buildUrl({
    type: item.type,
    id: item.id,
    season: s,
    episode: e,
    progress: resumeAt,
    color: "e50914",
  });

  playerState.current = { id: item.id, type: item.type, season: s, episode: e };
  playerState.isOpen = true;

  closeDetail(false);
  // The detail close restored focus to the original card; capture it so
  // closing the player lands the keyboard cursor back on that same card.
  rememberReturnFocus("playerReturnFocus");
  const episodeLabel =
    item.type === "tv" && s && e ? ` S${s}E${e}` : "";
  setDocumentTitle(`Watching ${item.title}${episodeLabel}`);

  if (updateUrl) {
    let watchHash;
    if (item.type === "tv") {
      watchHash = season && episode ? `#tv/${item.id}/${s}/${e}` : `#tv/${item.id}`;
    } else {
      watchHash = `#movie/${item.id}`;
    }
    history.pushState(
      { isPlayer: true, type: item.type, id: item.id, season: s, episode: e },
      "",
      watchHash,
    );
  }

  playerState.ignoreMessages = false;

  // A quick close (or a second Play) must never let a stale timer inject an
  // iframe and start audio in the background.
  if (playerState.mountTimer) clearTimeout(playerState.mountTimer);
  const mountItem = playerState.current;
  playerState.mountTimer = setTimeout(() => {
    playerState.mountTimer = null;
    if (!playerState.isOpen || playerState.current !== mountItem) return;
    const frame = document.getElementById("player-frame");
    if (!frame) return;
    frame.innerHTML = `<iframe src="${url}" allow="encrypted-media; autoplay *; fullscreen *; picture-in-picture" allowfullscreen></iframe>`;
  }, 150);

  const quickText = document.getElementById("player-quick-source-text");
  if (quickText) quickText.textContent = `Player: ${providerLabel()}`;

  const topActions = document.querySelector(".player-top-actions");
  if (topActions) {
    topActions.classList.remove("faded");
    resetPlayerTipTimer(4000);
  }

  document.getElementById("player-overlay").classList.add("active");
  document.body.style.overflow = "hidden";
}

function destroyPlayerFrame() {
  if (playerState.mountTimer) {
    clearTimeout(playerState.mountTimer);
    playerState.mountTimer = null;
  }
  playerState.isOpen = false;
  playerState.ignoreMessages = true;
  playerState.current = null;
  const wrap = document.getElementById("player-frame");
  const iframe = wrap.querySelector("iframe");
  if (iframe) {
    iframe.src = "about:blank";
    iframe.remove();
  }
  wrap.innerHTML = "";
}

function closePlayer(updateUrl = true) {
  playerState.isOpen = false;
  if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
  playerState.ignoreMessages = true;
  destroyPlayerFrame();
  document.getElementById("player-overlay").classList.remove("active");
  syncBodyScrollLock();
  preserveViewportDuring(() => buildContinueRow());
  restoreReturnFocus("playerReturnFocus");
  setPageTitle();

  if (updateUrl) {
    if (appState.page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", "#" + appState.page);
    }
  }
}

async function applyFilter(genreId, genreName) {
  const sp = document.getElementById("search-page");
  const mr = document.getElementById("main-rows");
  const he = document.getElementById("hero");
  const ml = document.getElementById("mylist-page");

  searchState.filter = { id: genreId, name: genreName };
  searchState.filterPaging = 1;
  searchState.query = "";
  document.getElementById("infinite-scroll-sentinel").style.display = "block";
  navTo("filter", false);

  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Movies & Shows: <span>${escapeHtml(genreName)}</span>`;
  const grid = document.getElementById("search-grid");
  renderGridSkeleton(grid);

  try {
    const params = { with_genres: genreId };
    if (genreName === "Anime") params.with_original_language = "ja";

    const [m, t] = await Promise.all([
      tmdb("/discover/movie", params),
      tmdb("/discover/tv", params),
    ]);
    const items = [
      ...(m.results || []).map((r) => norm(r, "movie")),
      ...(t.results || []).map((r) => norm(r, "tv")),
    ].filter((i) => i && i.poster);

    if (!items.length) {
      searchState.items = [];
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3" /></svg><h3>No matches found</h3><p>Try selecting a different genre.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="navTo(\'home\')">Browse Home</button></div>';
      return;
    }
    searchState.items = items;
    renderResultGrid();
  } catch (e) {
    grid.innerHTML = `<div style="grid-column: 1 / -1;">${errorMarkup(
      "Something went wrong",
      "We couldn't load this genre. Try again.",
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="navTo(\'home\')">Browse Home</button>',
    )}</div>`;
    bindRetry(grid, () => applyFilter(genreId, genreName));
  }
}

function renderResultGrid() {
  const grid = document.getElementById("search-grid");
  if (!grid) return;
  let items = [...searchState.items];
  if (searchState.type !== "all") items = items.filter((i) => i.type === searchState.type);
  if (searchState.sort === "newest")
    items.sort((a, b) =>
      String(b.date || "").localeCompare(String(a.date || "")),
    );
  else if (searchState.sort === "popular")
    items.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
  else
    items.sort(
      (a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0),
    );

  grid.innerHTML = "";
  if (!items.length) {
    const label =
      searchState.type === "tv"
        ? "shows"
        : searchState.type === "movie"
          ? "movies"
          : "titles";
    grid.innerHTML = `<div class="empty-state" style="grid-column: 1 / -1;"><h3>No ${label} here</h3><p>Try a different filter or sort.</p></div>`;
    return;
  }
  items.forEach((i) => grid.appendChild(makeCard(i)));
}

async function doSearch(q) {
  const sp = document.getElementById("search-page");
  const mr = document.getElementById("main-rows");
  const he = document.getElementById("hero");
  const ml = document.getElementById("mylist-page");

  if (!q.trim()) {
    sp.classList.remove("active");
    ml.classList.remove("active");
    mr.style.display = "";
    he.style.display = "";
    resetSearchState();
    setPageTitle();
    return;
  }
  searchState.query = q;
  searchState.page = 1;
  searchState.filter = null;
  document.getElementById("infinite-scroll-sentinel").style.display = "block";
  he.style.display = "none";
  mr.style.display = "none";
  ml.classList.remove("active");
  sp.classList.add("active");
  setPageTitle();

  document.getElementById("search-heading").innerHTML =
    `Search results for "<span>${escapeHtml(q)}</span>"`;
  const grid = document.getElementById("search-grid");
  renderGridSkeleton(grid);

  try {
    const data = await tmdb("/search/multi", { query: q });
    const items = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.poster);
    if (!items.length) {
      searchState.items = [];
      grid.innerHTML =
        '<div class="empty-state" style="grid-column: 1 / -1;"><svg width="60" height="60" viewBox="0 0 24 24" fill="none" stroke="#555" stroke-width="1"><circle cx="11" cy="11" r="8"></circle><line x1="21" y1="21" x2="16.65" y2="16.65"></line></svg><h3>No results found</h3><p>Try adjusting your search query.</p><button class="btn-hero btn-white" style="margin-top: 20px;" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button></div>';
      return;
    }
    searchState.items = items;
    renderResultGrid();
  } catch (e) {
    grid.innerHTML = `<div style="grid-column: 1 / -1;">${errorMarkup(
      "Something went wrong",
      "We couldn't finish this search. Try again.",
      '<button type="button" class="btn-hero btn-gray" style="margin-top:10px;" onclick="document.getElementById(\'search-clear\').click()">Clear Search</button>',
    )}</div>`;
    bindRetry(grid, () => doSearch(q));
  }
}

async function fetchSuggestions(q) {
  const box = document.getElementById("search-suggestions");
  if (!q || q.length < 2) {
    box.classList.remove("active");
    box.innerHTML = "";
    return;
  }
  try {
    const data = await tmdb("/search/multi", { query: q });
    const items = (data.results || [])
      .map((r) => norm(r))
      .filter((i) => i && i.poster)
      .slice(0, 6);
    if (!items.length) {
      box.classList.remove("active");
      box.innerHTML = "";
      return;
    }
    box.innerHTML =
      items
        .map(
          (i) => `
            <div class="suggest-item" tabindex="0" role="button" aria-label="${escapeHtml(i.title)}" onkeydown="if(event.key==='Enter'||event.key===' ') { event.preventDefault(); this.click(); }" data-id="${escapeHtml(i.id)}" data-type="${escapeHtml(i.type)}">
                <img class="suggest-poster" src="${escapeHtml(i.poster)}" alt="${escapeHtml(i.title)}" loading="lazy" onerror="this.style.background='#333'">
                <div class="suggest-info">
                    <div class="suggest-title">${escapeHtml(i.title)}</div>
                    <div class="suggest-meta">
                        <span class="sug-type">${i.type === "tv" ? "Series" : "Movie"}</span>
                        ${i.year ? ` · ${escapeHtml(i.year)}` : ""}
                        ${i.rating ? ` · ★ ${i.rating}` : ""}
                    </div>
                </div>
            </div>
        `,
        )
        .join("") +
      `<div class="suggest-footer" id="suggest-see-all">See all results for "${escapeHtml(q)}"</div>`;
    box.querySelectorAll(".suggest-item").forEach((el, idx) => {
      el.onclick = () => {
        addRecentSearch(q);
        box.classList.remove("active");
        box.innerHTML = "";
        openDetail(items[idx]);
      };
    });
    document.getElementById("suggest-see-all").onclick = () => {
      addRecentSearch(q);
      box.classList.remove("active");
      box.innerHTML = "";
      doSearch(q);
    };
    box.classList.add("active");
  } catch (_) {
    box.classList.remove("active");
  }
}

function hideSuggestions() {
  const box = document.getElementById("search-suggestions");
  box.classList.remove("active");
  box.innerHTML = "";
}

function getRecentSearches() {
  try {
    const arr = JSON.parse(safeStorageGet("vk_recent_searches") || "[]");
    return Array.isArray(arr)
      ? arr.filter((s) => typeof s === "string" && s.trim()).slice(0, 8)
      : [];
  } catch (_) {
    return [];
  }
}

function addRecentSearch(q) {
  const term = String(q || "").trim();
  if (term.length < 2) return;
  const list = getRecentSearches().filter(
    (s) => s.toLowerCase() !== term.toLowerCase(),
  );
  list.unshift(term);
  try {
    safeStorageSet("vk_recent_searches", JSON.stringify(list.slice(0, 8)));
  } catch (_) {}
}

function clearRecentSearches() {
  try {
    safeStorageRemove("vk_recent_searches");
  } catch (_) {}
}

function showRecentSearches() {
  const box = document.getElementById("search-suggestions");
  const list = getRecentSearches();
  if (!box || !list.length) return false;
  const clock =
    '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 14"/></svg>';
  box.innerHTML =
    list
      .map(
        (q) => `
        <div class="suggest-item recent-item" tabindex="0" role="button" aria-label="Search for ${escapeHtml(q)}">
            <div class="suggest-recent-icon">${clock}</div>
            <div class="suggest-info">
                <div class="suggest-title">${escapeHtml(q)}</div>
            </div>
        </div>`,
      )
      .join("") +
    '<div class="suggest-footer" id="recent-clear">Clear recent searches</div>';
  box.querySelectorAll(".recent-item").forEach((el, idx) => {
    el.onclick = () => {
      const val = list[idx];
      const input = document.getElementById("search-input");
      if (input) input.value = val;
      document.getElementById("search-wrapper").classList.add("has-text");
      addRecentSearch(val);
      hideSuggestions();
      doSearch(val);
    };
  });
  const clearBtn = document.getElementById("recent-clear");
  if (clearBtn)
    clearBtn.onclick = () => {
      clearRecentSearches();
      hideSuggestions();
    };
  box.classList.add("active");
  return true;
}

function moveSuggestion(dir) {
  const box = document.getElementById("search-suggestions");
  if (!box || !box.classList.contains("active")) return;
  const items = [...box.querySelectorAll(".suggest-item")];
  if (!items.length) return;
  let idx = items.findIndex((el) => el.classList.contains("hover"));
  if (idx < 0) idx = dir > 0 ? 0 : items.length - 1;
  else idx = (idx + dir + items.length) % items.length;
  items.forEach((el, i) => el.classList.toggle("hover", i === idx));
  items[idx].scrollIntoView({ block: "nearest" });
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

function toggleMyList(item) {
  const ls = [...getMyList()];
  const key = myListKey(item.id, item.type);
  const idx = ls.findIndex((i) => myListKey(i.id, i.type) === key);
  if (idx >= 0) {
    ls.splice(idx, 1);
    showToast("Removed from My List");
  } else {
    ls.unshift({
      id: item.id,
      title: item.title,
      type: item.type,
      poster: item.poster,
      backdrop: item.backdrop,
      desc: item.desc,
      rating: item.rating,
      year: item.year,
      date: item.date || "",
      releaseStatus: item.releaseStatus || "",
      genreIds: item.genreIds || [],
    });
    showToast("Added to My List");
  }
  const stored = ls.slice(0, 100);
  safeStorageSet("vk_mylist", JSON.stringify(stored));
  appState.myListCache = stored;
  syncMyListCount();
}

function syncMyListCount() {
  const count = getMyList().length;
  document.querySelectorAll(".mylist-count").forEach((el) => {
    el.textContent = String(count);
    el.setAttribute("aria-label", `${count} ${count === 1 ? "item" : "items"}`);
    el.classList.toggle("hidden", count === 0);
  });
}
function showMyList() {
  const ls = getMyList(),
    g = document.getElementById("mylist-grid"),
    em = document.getElementById("mylist-empty");
  g.innerHTML = "";
  if (!ls.length) {
    em.classList.remove("hidden");
    return;
  }
  em.classList.add("hidden");
  const sorted = [...ls];
  if (uiState.listSort === "az")
    sorted.sort((a, b) =>
      String(a.title || "").localeCompare(String(b.title || "")),
    );
  else if (uiState.listSort === "rating")
    sorted.sort(
      (a, b) => (parseFloat(b.rating) || 0) - (parseFloat(a.rating) || 0),
    );
  sorted.forEach((i) => g.appendChild(makeCard(i)));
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

function removeFromContinueWatching(item) {
  const h = readJsonArray("vk_hist").filter(
    (x) => !(String(x.id) === String(item.id) && x.type === item.type),
  );
  safeStorageSet("vk_hist", JSON.stringify(h));
  removeProgressForItem(item);
  invalidateTasteProfile();
  buildContinueRow();
  buildTasteRow();
  showToast("Removed from Continue Watching");
}

function buildContinueRow() {
  const old = document.querySelector('[data-rowid="continue"]');
  if (old) old.remove();
  const h = readJsonArray("vk_hist").filter((x) => {
    const p = getProgress(x.id, x.type);
    return p && ((p.currentTime || 0) > 0 || (p.progress || 0) > 0);
  });
  if (!h.length) return;
  const main = document.getElementById("main-rows");
  main.insertBefore(
    makeRow(
      { id: "continue", title: "Continue Watching for You", mediaType: "all" },
      h,
    ),
    main.firstChild,
  );
}

async function buildTasteRow() {
  const old = document.querySelector('[data-rowid="taste"]');
  if (old) old.remove();

  const taste = getTasteProfile();
  if (!taste.hasTaste || !taste.topGenres.length) return;

  try {
    const candidates = await fetchTasteCandidates();
    const hero = appState.hero;
    const items = candidates
      .map((item) => ({ item, match: computeMatch(item) ?? 0 }))
      .filter((entry) => entry.match > 0)
      .filter(
        (entry) =>
          !hero ||
          String(entry.item.id) !== String(hero.id) ||
          entry.item.type !== hero.type,
      )
      .sort((a, b) => b.match - a.match)
      .slice(0, 24)
      .map((entry) => entry.item);

    if (!items.length) return;

    const main = document.getElementById("main-rows");
    const continueRow = document.querySelector('[data-rowid="continue"]');
    const row = makeRow(
      { id: "taste", title: "Recommended for You", mediaType: "all" },
      items,
    );
    main.insertBefore(row, continueRow ? continueRow.nextSibling : main.firstChild);
  } catch (e) {
    console.warn("Taste recommendations", e);
  }
}

function saveProgress(data) {
  if (!data || !data.id || !data.mediaType) return;
  const id = String(data.id);
  const mediaType = data.mediaType;

  const existing =
    getProgress(id, mediaType, data.season, data.episode) ||
    getProgress(id, mediaType);

  const newCurrentTime =
    typeof data.currentTime === "number" ? data.currentTime : data.currentTime || 0;
  const newDuration =
    typeof data.duration === "number" ? data.duration : data.duration || 0;
  const newProgress =
    typeof data.progress === "number" ? data.progress : data.progress || 0;

  // Protect against overwriting valid saved progress with initial 0/near-0 values when player first mounts
  if (
    existing &&
    existing.currentTime > 5 &&
    newCurrentTime < 3 &&
    newProgress < 1
  ) {
    return;
  }

  const payload = {
    id: id,
    mediaType: mediaType,
    currentTime:
      newCurrentTime > 0
        ? newCurrentTime
        : existing
        ? existing.currentTime || 0
        : 0,
    duration:
      newDuration > 0
        ? newDuration
        : existing
        ? existing.duration || 0
        : 0,
    progress:
      newProgress > 0
        ? newProgress
        : existing
        ? existing.progress || 0
        : 0,
    season: data.season || (existing ? existing.season : null),
    episode: data.episode || (existing ? existing.episode : null),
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

function navTo(page, updateUrl = true, refreshHero = true) {
  appState.page = page;
  if (updateUrl) {
    if (page === "home") {
      history.pushState(
        null,
        "",
        window.location.pathname + window.location.search,
      );
    } else {
      history.pushState(null, "", "#" + page);
    }
  }
  document
    .querySelectorAll(".nav-link")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));
  document
    .querySelectorAll(".mobile-dropdown-item")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));
  document
    .querySelectorAll(".bottom-nav-item")
    .forEach((el) => el.classList.toggle("active", el.dataset.page === page));

  if (page === "home") resetSearchState();

  document.getElementById("mobile-dropdown").classList.remove("open");

  const he = document.getElementById("hero"),
    mr = document.getElementById("main-rows");
  const sp = document.getElementById("search-page"),
    ml = document.getElementById("mylist-page");
  document.getElementById("search-input").value = "";
  sp.classList.remove("active");
  setPageTitle();

  if (page === "mylist") {
    he.style.display = "none";
    mr.style.display = "none";
    ml.classList.add("active");
    showMyList();
    return;
  }
  ml.classList.remove("active");
  he.style.display = "";
  mr.style.display = "";
  const expectedType = heroTypeForPage(page);
  document.querySelectorAll(".content-row").forEach((row) => {
    const t = row.dataset.type;
    if (t === "all") {
      applyTabFilterToRow(row, page);
      return;
    }
    row.classList.toggle(
      "hidden",
      Boolean(expectedType) && t !== expectedType,
    );
  });
  if (refreshHero && ["home", "movies", "tv"].includes(page)) pickHero(page);
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function makeInteractive(el) {
  if (!el) return;
  el.addEventListener("keydown", (e) => {
    // Nested buttons (e.g. account settings) must handle their own keys.
    if (e.target !== el) return;
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      el.click();
    }
  });
}

function wireListeners() {
  wireCardDelegation();

  function setVh() {
    const vh =
      (window.visualViewport
        ? window.visualViewport.height
        : window.innerHeight) * 0.01;
    document.documentElement.style.setProperty("--vh", vh + "px");
  }
  setVh();
  window.addEventListener("resize", setVh, { passive: true });
  if (window.visualViewport)
    window.visualViewport.addEventListener("resize", setVh, { passive: true });
  window.addEventListener("orientationchange", () => setTimeout(setVh, 150));

  let scrollTicking = false;
  window.addEventListener(
    "scroll",
    () => {
      if (!scrollTicking) {
        requestAnimationFrame(() => {
          document
            .getElementById("navbar")
            .classList.toggle("solid", window.scrollY > 10);
          const topBtn = document.getElementById("to-top");
          if (topBtn) topBtn.classList.toggle("show", window.scrollY > 600);
          scrollTicking = false;
        });
        scrollTicking = true;
      }
    },
    { passive: true },
  );

  document.querySelectorAll(".nav-link").forEach((el) => {
    el.onclick = () => navTo(el.dataset.page);
    makeInteractive(el);
  });
  document.querySelectorAll(".mobile-dropdown-item").forEach((el) => {
    el.onclick = (e) => {
      if (el.dataset.page === "filter") {
        e.stopPropagation();
        document.getElementById("mobile-dropdown").classList.remove("open");
        document.getElementById("filter-dropdown").classList.toggle("open");
        const fb = document.getElementById("filter-btn");
        if (fb) fb.classList.toggle("open");
        return;
      }
      navTo(el.dataset.page);
    };
    makeInteractive(el);
  });
  document.querySelectorAll(".bottom-nav-item").forEach((el) => {
    el.onclick = () => navTo(el.dataset.page);
    makeInteractive(el);
  });
  const logoBtn = document.getElementById("logo-btn");
  if (logoBtn) {
    logoBtn.onclick = () => navTo("home");
    makeInteractive(logoBtn);
  }

  window.addEventListener("popstate", (e) => {
    const route = parseHash(window.location.hash);
    const detailOverlay = document.getElementById("detail-overlay");
    const playerOverlay = document.getElementById("player-overlay");
    const isDetailActive =
      detailOverlay && detailOverlay.classList.contains("active");
    const isPlayerActive =
      playerOverlay && playerOverlay.classList.contains("active");

    if (route.mode === "browse") {
      if (isPlayerActive) closePlayer(false);
      loadDetailFromUrl(route.type, route.id);
    } else if (route.mode === "watch") {
      if (isDetailActive) closeDetail(false);
      loadPlayerFromUrl(route.type, route.id, route.season, route.episode);
    } else {
      if (isPlayerActive) closePlayer(false);
      if (isDetailActive) closeDetail(false);
      if (
        ["home", "movies", "tv", "mylist"].includes(route.page) &&
        appState.page !== route.page
      ) {
        navTo(route.page, false);
      }
    }
  });

  const mobileMenuBtn = document.getElementById("mobile-menu-btn");
  if (mobileMenuBtn) {
    mobileMenuBtn.onclick = () =>
      document.getElementById("mobile-dropdown").classList.toggle("open");
    makeInteractive(mobileMenuBtn);
  }

  document.querySelectorAll("#result-type button").forEach((btn) => {
    btn.onclick = () => {
      searchState.type = btn.dataset.type;
      document
        .querySelectorAll("#result-type button")
        .forEach((b) => b.classList.toggle("active", b === btn));
      renderResultGrid();
    };
  });
  const sortSel = document.getElementById("result-sort");
  if (sortSel)
    sortSel.onchange = () => {
      searchState.sort = sortSel.value;
      if (
        document.getElementById("search-page").classList.contains("active")
      )
        renderResultGrid();
    };

  const listSortSel = document.getElementById("mylist-sort");
  if (listSortSel)
    listSortSel.onchange = () => {
      uiState.listSort = listSortSel.value;
      if (appState.page === "mylist") showMyList();
    };

  const shuffleBtn = document.getElementById("shuffle-btn");
  if (shuffleBtn) {
    shuffleBtn.onclick = () => {
      const go = (data) => {
        const pool = (data.results || [])
          .map((r) => norm(r))
          .filter((i) => i && i.backdrop && !isUnreleased(i));
        const list = pool.length
          ? pool
          : (data.results || []).map((r) => norm(r)).filter(Boolean);
        if (!list.length) {
          showToast("Nothing to shuffle right now");
          return;
        }
        openDetail(list[Math.floor(Math.random() * list.length)]);
      };
      if (appState.trending) go(appState.trending);
      else
        tmdb("/trending/all/week")
          .then(go)
          .catch(() => showToast("Couldn't load a pick try again"));
    };
    makeInteractive(shuffleBtn);
  }

  const toTopBtn = document.getElementById("to-top");
  if (toTopBtn)
    toTopBtn.onclick = () =>
      window.scrollTo({ top: 0, behavior: "smooth" });

  const filterBtn = document.getElementById("filter-btn");
  const filterDrop = document.getElementById("filter-dropdown");
  if (filterBtn) {
    filterBtn.onclick = (e) => {
      e.stopPropagation();
      filterDrop.classList.toggle("open");
      filterBtn.classList.toggle("open");
    };
  }

  const mobileFilterTrigger = document.getElementById("mobile-filter-trigger");
  if (mobileFilterTrigger) {
    mobileFilterTrigger.onclick = (e) => {
      e.stopPropagation();
      filterDrop.classList.toggle("open");
      if (filterBtn) filterBtn.classList.toggle("open");
    };
  }

  const sw = document.getElementById("search-wrapper"),
    si = document.getElementById("search-input");
  document.getElementById("search-btn").onclick = () => {
    sw.classList.toggle("open");
    if (sw.classList.contains("open")) setTimeout(() => si.focus(), 50);
    else {
      si.value = "";
      sw.classList.remove("has-text");
      doSearch("");
      hideSuggestions();
    }
  };
  document.getElementById("search-clear").onclick = () => {
    si.value = "";
    sw.classList.remove("has-text");
    doSearch("");
    hideSuggestions();
    si.focus();
  };
  si.oninput = () => {
    sw.classList.toggle("has-text", si.value.trim().length > 0);
    clearTimeout(searchState.searchTimer);
    clearTimeout(searchState.suggestTimer);
    const val = si.value;
    if (!val.trim()) {
      hideSuggestions();
      showRecentSearches();
      return;
    }
    searchState.suggestTimer = setTimeout(() => fetchSuggestions(val), 250);
    searchState.searchTimer = setTimeout(() => {
      hideSuggestions();
      addRecentSearch(val);
      doSearch(val);
    }, 8000);
  };
  si.onfocus = () => {
    if (!si.value.trim()) showRecentSearches();
  };
  si.onkeydown = (e) => {
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      moveSuggestion(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (e.key === "Escape") {
      // Handle search locally so the global Escape chain doesn't also close
      // a modal that happens to be open behind the search box.
      e.preventDefault();
      e.stopPropagation();
      si.value = "";
      sw.classList.remove("open");
      sw.classList.remove("has-text");
      doSearch("");
      hideSuggestions();
    }
    if (e.key === "Enter") {
      e.preventDefault();
      const box = document.getElementById("search-suggestions");
      const hovered =
        box && box.classList.contains("active")
          ? box.querySelector(".suggest-item.hover")
          : null;
      if (hovered) {
        hovered.click();
        return;
      }
      clearTimeout(searchState.searchTimer);
      clearTimeout(searchState.suggestTimer);
      hideSuggestions();
      addRecentSearch(si.value);
      doSearch(si.value);
    }
  };

  document.getElementById("detail-close-btn").onclick = closeDetail;
  document.getElementById("detail-overlay").onclick = (e) => {
    if (e.target === e.currentTarget) closeDetail();
  };

  document.getElementById("player-back-btn").onclick = closePlayer;

  const quickSourceBtn = document.getElementById("player-quick-source-btn");
  if (quickSourceBtn) {
    quickSourceBtn.onclick = (e) => {
      e.stopPropagation();
      cyclePlayerSource(true);
    };
  }

  const tipSwitchBtn = document.getElementById("player-tip-switch-btn");
  if (tipSwitchBtn) {
    tipSwitchBtn.onclick = (e) => {
      e.stopPropagation();
      cyclePlayerSource(true);
      resetPlayerTipTimer(4000);
    };
  }

  const tipCloseBtn = document.getElementById("player-tip-close-btn");
  if (tipCloseBtn) {
    tipCloseBtn.onclick = (e) => {
      e.stopPropagation();
      if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
      const topActions = document.querySelector(".player-top-actions");
      if (topActions) topActions.classList.add("faded");
    };
  }

  const tipEl = document.querySelector(".player-top-actions");
  if (tipEl) {
    tipEl.onmouseenter = () => {
      if (playerState.tipTimer) clearTimeout(playerState.tipTimer);
    };
    tipEl.onmouseleave = () => {
      resetPlayerTipTimer(4000);
    };
  }

  document.onkeydown = (e) => {
    const active = document.activeElement;
    const typing =
      active &&
      (active.tagName === "INPUT" ||
        active.tagName === "TEXTAREA" ||
        active.tagName === "SELECT" ||
        active.isContentEditable);

    if ((e.ctrlKey || e.metaKey) && (e.key === "k" || e.key === "K")) {
      e.preventDefault();
      const wrap = document.getElementById("search-wrapper");
      const input = document.getElementById("search-input");
      wrap.classList.add("open");
      setTimeout(() => {
        input.focus();
        if (!input.value.trim()) showRecentSearches();
      }, 30);
      return;
    }
    if (e.key === "/" && !typing) {
      e.preventDefault();
      const wrap = document.getElementById("search-wrapper");
      const input = document.getElementById("search-input");
      wrap.classList.add("open");
      setTimeout(() => {
        input.focus();
        if (!input.value.trim()) showRecentSearches();
      }, 30);
      return;
    }

    if (e.key !== "Escape") return;
    closeTopmostModal();
  };

  window.addEventListener("beforeunload", (e) => {
    if (playerState.isOpen) {
      e.preventDefault();
      e.returnValue = "";
    }
  });

  window.addEventListener("message", (ev) => {
    if (playerState.ignoreMessages) return;

    const trustedPlayerOrigin =
      ev.origin === "https://vidlink.pro" ||
      ev.origin === "https://www.vidlink.pro" ||
      ev.origin === "https://vidy.st" ||
      ev.origin === "https://www.vidy.st" ||
      ev.origin === "https://vidsrc.ru" ||
      ev.origin === "https://www.vidsrc.ru";
    if (!trustedPlayerOrigin) return;

    try {
      const msg = typeof ev.data === "string" ? JSON.parse(ev.data) : ev.data;
      if (!msg || typeof msg !== "object") return;

      // Handle MEDIA_DATA (from Vidy, VidLink or VidSrc)
      if (msg.type === "MEDIA_DATA" && msg.data) {
        const hist = typeof msg.data === "string" ? JSON.parse(msg.data) : msg.data;
        if (hist) {
          // vidsrc.ru sends { id, type: 'movie'|'tv', title, progress: { watched, duration } }
          if (
            hist.id &&
            !hist.mediaType &&
            (hist.type === "movie" || hist.type === "tv")
          ) {
            const p = hist.progress || {};
            const watched = Number(p.watched) || 0;
            const dur = Number(p.duration) || 0;
            saveProgress({
              id: String(hist.id),
              mediaType: hist.type,
              season: (playerState.current && playerState.current.season) || null,
              episode: (playerState.current && playerState.current.episode) || null,
              currentTime: watched,
              duration: dur,
              progress: dur > 0 ? Math.min(100, (watched / dur) * 100) : 0,
            });
            return;
          }
          if (hist.id && hist.mediaType) {
            saveProgress(hist);
          } else if (playerState.current && hist[playerState.current.id]) {
            const item = hist[playerState.current.id];
            const p = item.progress || {};
            const watched = Number(p.watched) || 0;
            const dur = Number(p.duration) || 0;
            if (dur > 0 || watched > 0) {
              saveProgress({
                id: playerState.current.id,
                mediaType: playerState.current.type,
                season: playerState.current.season,
                episode: playerState.current.episode,
                currentTime: watched,
                duration: dur,
                progress: dur > 0 ? Math.min(100, (watched / dur) * 100) : 0,
              });
            }
          }
        }
        return;
      }

      // Handle PLAYER_EVENT (lifecycle events from VidLink / Vidy)
      if (msg.type === "PLAYER_EVENT") {
        const d = msg.data || msg;
        const evt = d.event || msg.event;
        if (
          evt === "timeupdate" ||
          evt === "play" ||
          evt === "pause" ||
          evt === "seeked" ||
          evt === "ended"
        ) {
          const id = (playerState.current && playerState.current.id) || d.mtmdbId;
          const mediaType = (playerState.current && playerState.current.type) || d.mediaType || "movie";
          const season = (playerState.current && playerState.current.season) || d.season || null;
          const episode = (playerState.current && playerState.current.episode) || d.episode || null;

          if (!id) return;

          const currentTime =
            typeof d.currentTime === "number" && d.currentTime > 0
              ? d.currentTime
              : typeof msg.currentTime === "number" && msg.currentTime > 0
                ? msg.currentTime
                : 0;
          const duration =
            typeof d.duration === "number" && d.duration > 0
              ? d.duration
              : typeof msg.duration === "number" && msg.duration > 0
                ? msg.duration
                : 0;

          saveProgress({
            id: String(id),
            mediaType: mediaType,
            season: season,
            episode: episode,
            currentTime,
            duration,
            progress:
              duration > 0
                ? Math.min(100, (currentTime / duration) * 100)
                : evt === "ended"
                  ? 100
                  : 0,
          });
        }
      }
    } catch (_) {}
  });

  const avatar = document.getElementById("nav-avatar");
  const accDrop = document.getElementById("account-dropdown");
  if (avatar) {
    avatar.onclick = (e) => {
      e.stopPropagation();
      accDrop.classList.toggle("open");
      avatar.classList.toggle("open");
    };
    makeInteractive(avatar);
  }

  wireNotifActions();
  wireSettingsActions();

  document.addEventListener("click", (e) => {
    const searchWrap = document.getElementById("search-wrapper");
    if (searchWrap && !searchWrap.contains(e.target)) hideSuggestions();

    if (
      filterDrop.classList.contains("open") &&
      !filterDrop.contains(e.target) &&
      !filterBtn.contains(e.target) &&
      (!mobileFilterTrigger || !mobileFilterTrigger.contains(e.target))
    ) {
      filterDrop.classList.remove("open");
      if (filterBtn) filterBtn.classList.remove("open");
    }

    const dd = document.getElementById("mobile-dropdown");
    const btn = document.getElementById("mobile-menu-btn");
    if (
      dd.classList.contains("open") &&
      !dd.contains(e.target) &&
      !btn.contains(e.target)
    )
      dd.classList.remove("open");
    if (accDrop.classList.contains("open") && !avatar.contains(e.target)) {
      accDrop.classList.remove("open");
      avatar.classList.remove("open");
      resetConfirmStates();
    }

    const ratingControl = document.getElementById("detail-rating-control");
    if (ratingControl && !ratingControl.contains(e.target)) {
      closeRatingMenu();
    }

    const notifDrop = document.getElementById("notification-dropdown");
    const notifBtn = document.getElementById("notif-btn");
    if (notifDrop && notifBtn && notifDrop.classList.contains("open") && !notifDrop.contains(e.target) && !notifBtn.contains(e.target)) {
      notifDrop.classList.remove("open");
    }
  });
}

function showToast(msg) {
  const t = document.getElementById("account-toast");
  t.textContent = msg;
  t.classList.add("show");
  if (uiState.toastTimer) clearTimeout(uiState.toastTimer);
  uiState.toastTimer = setTimeout(() => {
    t.classList.remove("show");
    uiState.toastTimer = null;
  }, 2500);
}

function resetConfirmStates() {
  document.querySelectorAll(".account-item.confirm").forEach((el) => {
    el.classList.remove("confirm");
    el.querySelector("span").textContent = el.dataset.label;
  });
}

function settingsConfirm(btn, action) {
  if (btn.classList.contains("confirm")) {
    btn.classList.remove("confirm");
    btn.classList.add("done");
    action();
    btn.querySelector("span").textContent = "Done!";
    setTimeout(() => {
      btn.classList.remove("done");
      btn.querySelector("span").textContent = btn.dataset.label;
    }, 1500);
    return;
  }
  resetConfirmStates();
  btn.dataset.label =
    btn.dataset.label || btn.querySelector("span").textContent;
  btn.classList.add("confirm");
  btn.querySelector("span").textContent = "Click again to confirm";
}

function wireNotifActions() {
  const VERS = "v1.1.1";
  const btn = document.getElementById("notif-btn");
  const drop = document.getElementById("notification-dropdown");
  const dot = document.getElementById("notif-dot");
  const seenBtn = document.getElementById("notif-mark-seen");
  if (!btn || !drop || !dot || !seenBtn) return;

  const refreshDot = () => {
    dot.classList.toggle(
      "hidden",
      safeStorageGet("vk_whats_new_seen") === VERS,
    );
  };
  refreshDot();

  btn.onclick = (e) => {
    e.stopPropagation();
    drop.classList.toggle("open");
    if (drop.classList.contains("open")) {
      safeStorageSet("vk_whats_new_seen", VERS);
      refreshDot();
    }
  };
  seenBtn.onclick = () => {
    safeStorageSet("vk_whats_new_seen", VERS);
    refreshDot();
    drop.classList.remove("open");
  };
}

function wireSettingsActions() {
  document.getElementById("settings-clear-history").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageRemove("vk_hist");
      invalidateTasteProfile();
      const old = document.querySelector('[data-rowid="continue"]');
      if (old) old.remove();
      buildTasteRow();
      showToast("Watch history cleared");
    });
  };

  document.getElementById("settings-clear-progress").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageKeys()
        .filter((k) => k.startsWith("vk_p_"))
        .forEach((k) => safeStorageRemove(k));
      showToast("All progress reset");
    });
  };

  document.getElementById("settings-clear-list").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      safeStorageRemove("vk_mylist");
      appState.myListCache = [];
      syncMyListCount();
      if (appState.page === "mylist") showMyList();
      showToast("My List cleared");
    });
  };

  document.getElementById("settings-clear-cache").onclick = (e) => {
    e.stopPropagation();
    settingsConfirm(e.currentTarget, () => {
      try {
        sessionStorage.clear();
      } catch (_) {}
      safeStorageRemove("vk_likes");
      invalidateTasteProfile();
      buildTasteRow();
      showToast("Cache and recommendations cleared");
    });
  };

  document.getElementById("settings-about").onclick = (e) => {
    e.stopPropagation();
    const dd = document.getElementById("account-dropdown");
    dd.classList.remove("open");
    document.getElementById("nav-avatar").classList.remove("open");
    showToast("Dert v1.1.1  movie streaming powered by TMDB, VidLink, Vidy & VidSrc");
  };

  document.getElementById("settings-sync").onclick = (e) => {
    e.stopPropagation();
    document.getElementById("account-dropdown").classList.remove("open");
    document.getElementById("nav-avatar").classList.remove("open");
    openSyncModal();
  };

  const playerText = document.getElementById("player-source-text");
  if (playerText) playerText.textContent = `Player: ${providerLabel()}`;

  const playerToggleBtn = document.getElementById("settings-toggle-player");
  if (playerToggleBtn) {
    playerToggleBtn.onclick = (e) => {
      e.stopPropagation();
      cyclePlayerSource(true);
    };
  }
}

function syncBodyScrollLock() {
  const locked = [
    "detail-overlay",
    "player-overlay",
    "trailer-overlay",
    "legal-overlay",
    "sync-overlay",
  ].some((id) => {
    const el = document.getElementById(id);
    return el && el.classList.contains("active");
  });
  document.body.style.overflow = locked ? "hidden" : "";
}

function openSyncModal() {
  const ov = document.getElementById("sync-overlay");
  const pinDisplay = document.getElementById("sync-pin-display");
  pinDisplay.textContent = "------";
  pinDisplay.classList.remove("active", "copied");
  pinDisplay.removeAttribute("title");
  pinDisplay.onclick = null;
  pinDisplay.onkeydown = null;
  document.getElementById("sync-pin-timer").textContent = "";
  document.getElementById("sync-import-code").value = "";
  document.getElementById("sync-code-wrap").classList.remove("has-text");
  document.getElementById("sync-export-status").textContent = "";
  document.getElementById("sync-export-status").className = "sync-status";
  document.getElementById("sync-import-status").textContent = "";
  document.getElementById("sync-import-status").className = "sync-status";
  document.getElementById("sync-generate").disabled = false;
  document.getElementById("sync-generate").textContent = "Generate PIN";
  if (uiState.syncTimer) {
    clearInterval(uiState.syncTimer);
    uiState.syncTimer = null;
  }
  switchSyncTab("export");
  ov.classList.add("active");
  document.body.style.overflow = "hidden";
}

function closeSyncModal() {
  document.getElementById("sync-overlay").classList.remove("active");
  syncBodyScrollLock();
  if (uiState.syncTimer) {
    clearInterval(uiState.syncTimer);
    uiState.syncTimer = null;
  }
}

function openTrailer(key) {
  const ov = document.getElementById("trailer-overlay");
  const frame = document.getElementById("trailer-frame");
  if (!ov || !frame || !key) return;
  const trailerUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(key)}`;
  if (location.protocol === "file:") {
    window.open(trailerUrl, "_blank", "noopener,noreferrer");
    return;
  }
  frame.innerHTML = `<iframe src="https://www.youtube-nocookie.com/embed/${encodeURIComponent(
    key,
  )}?autoplay=1&rel=0" title="Trailer" referrerpolicy="strict-origin-when-cross-origin" allow="accelerometer; autoplay; encrypted-media; picture-in-picture" allowfullscreen></iframe>`;
  ov.classList.add("active");
  document.body.style.overflow = "hidden";
}

function closeTrailer() {
  const ov = document.getElementById("trailer-overlay");
  const frame = document.getElementById("trailer-frame");
  if (!ov) return;
  ov.classList.remove("active");
  if (frame) frame.innerHTML = "";
  syncBodyScrollLock();
}

(function wireTrailerModal() {
  const ov = document.getElementById("trailer-overlay");
  const closeBtn = document.getElementById("trailer-close");
  if (!ov || !closeBtn) return;
  closeBtn.onclick = closeTrailer;
  ov.onclick = (e) => {
    if (e.target === e.currentTarget) closeTrailer();
  };
})();

function openLegalModal() {
  const ov = document.getElementById("legal-overlay");
  if (!ov) return;
  ov.classList.add("active");
  document.body.style.overflow = "hidden";
}

function closeLegalModal() {
  const ov = document.getElementById("legal-overlay");
  if (!ov) return;
  ov.classList.remove("active");
  syncBodyScrollLock();
}

(function wireLegalModal() {
  const ov = document.getElementById("legal-overlay");
  const openBtn = document.getElementById("legal-open");
  if (!ov || !openBtn) return;
  openBtn.onclick = openLegalModal;
  document.getElementById("legal-close").onclick = closeLegalModal;
  document.getElementById("legal-accept").onclick = closeLegalModal;
  ov.onclick = (e) => {
    if (e.target === e.currentTarget) closeLegalModal();
  };
  const menuItem = document.getElementById("settings-legal");
  if (menuItem)
    menuItem.onclick = (e) => {
      e.stopPropagation();
      document.getElementById("account-dropdown").classList.remove("open");
      document.getElementById("nav-avatar").classList.remove("open");
      openLegalModal();
    };
})();

function switchSyncTab(tab) {
  document
    .querySelectorAll(".sync-tab")
    .forEach((t) => t.classList.toggle("active", t.dataset.tab === tab));
  document
    .getElementById("sync-export-panel")
    .classList.toggle("hidden", tab !== "export");
  document
    .getElementById("sync-import-panel")
    .classList.toggle("hidden", tab !== "import");

  if (tab === "import") {
    setTimeout(() => {
      document.getElementById("sync-import-code").focus();
    }, 50);
  }
}

function getSyncData() {
  const data = {};
  const prefixes = ["vk_hist", "vk_mylist", "vk_likes", "vk_p_"];
  for (const key of safeStorageKeys()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      try {
        data[key] = JSON.parse(safeStorageGet(key));
      } catch (_) {
        data[key] = safeStorageGet(key);
      }
    }
  }
  return data;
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
    if (key.startsWith("vk_p_")) {
      progressCount++;
      return progressCount <= 5000 && isSyncProgress(key, value);
    }
    return false;
  });
}

async function generateSyncCode() {
  const status = document.getElementById("sync-export-status");
  const pinDisplay = document.getElementById("sync-pin-display");
  const timerEl = document.getElementById("sync-pin-timer");
  const btn = document.getElementById("sync-generate");

  if (IS_LOCAL) {
    status.textContent = "Cloud sync requires deployment to Vercel";
    status.className = "sync-status error";
    return;
  }

  const data = getSyncData();
  const keys = Object.keys(data);
  if (keys.length === 0) {
    status.textContent = "No data to export";
    status.className = "sync-status error";
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner btn-spinner"></div> Uploading...';
  status.textContent = "";
  status.className = "sync-status";

  try {
    const payload = JSON.stringify({ v: 1, t: Date.now(), d: data });
    const r = await fetch("/api/sync", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ data: payload }),
    });
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || "Upload failed");

    pinDisplay.textContent = result.pin;
    pinDisplay.classList.add("active");
    pinDisplay.title = "Click to copy";
    pinDisplay.onclick = () => {
      navigator.clipboard
        .writeText(result.pin)
        .then(() => {
          const orig = pinDisplay.textContent;
          pinDisplay.textContent = "COPIED";
          pinDisplay.classList.add("copied");
          showToast("PIN copied to clipboard!");
          setTimeout(() => {
            if (pinDisplay.classList.contains("active")) {
              pinDisplay.textContent = result.pin;
              pinDisplay.classList.remove("copied");
            }
          }, 1500);
        })
        .catch(() => {
          showToast("Failed to copy PIN");
        });
    };
    pinDisplay.onkeydown = (e) => {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        pinDisplay.click();
      }
    };
    status.textContent = `${keys.length} item${keys.length > 1 ? "s" : ""} ready to sync`;
    status.className = "sync-status success";
    btn.textContent = "Generate New PIN";
    btn.disabled = false;

    if (uiState.syncTimer) clearInterval(uiState.syncTimer);
    let remaining = 600;
    timerEl.textContent = "Expires in 10:00";
    uiState.syncTimer = setInterval(() => {
      remaining--;
      if (remaining <= 0) {
        clearInterval(uiState.syncTimer);
        uiState.syncTimer = null;
        timerEl.textContent = "PIN expired";
        pinDisplay.textContent = "------";
        pinDisplay.classList.remove("active", "copied");
        pinDisplay.removeAttribute("title");
        pinDisplay.onclick = null;
        pinDisplay.onkeydown = null;
        status.textContent = "PIN expired — generate a new one";
        status.className = "sync-status error";
        return;
      }
      const m = Math.floor(remaining / 60);
      const s = String(remaining % 60).padStart(2, "0");
      timerEl.textContent = `Expires in ${m}:${s}`;
    }, 1000);
  } catch (e) {
    status.textContent = e.message || "Failed to upload sync data";
    status.className = "sync-status error";
    btn.textContent = "Generate PIN";
    btn.disabled = false;
  }
}

async function importSyncCode() {
  const code = document.getElementById("sync-import-code").value.trim();
  const status = document.getElementById("sync-import-status");
  const btn = document.getElementById("sync-import-btn");

  if (IS_LOCAL) {
    status.textContent = "Cloud sync requires deployment to Vercel";
    status.className = "sync-status error";
    return;
  }

  if (!code || !/^\d{6}$/.test(code)) {
    status.textContent = "Enter a 6-digit PIN";
    status.className = "sync-status error";
    return;
  }

  btn.disabled = true;
  btn.innerHTML = '<div class="spinner btn-spinner"></div> Syncing...';
  status.textContent = "";

  try {
    const r = await fetch(`/api/sync?code=${code}`);
    const result = await r.json();
    if (!r.ok) throw new Error(result.error || "Sync failed");

    const parsed = JSON.parse(result.data);
    if (!isValidSyncData(parsed))
      throw new Error("Invalid or unsupported sync data");

    const entries = Object.entries(parsed.d);
    entries.forEach(([key, value]) => {
      safeStorageSet(key, JSON.stringify(value));
    });
    if (parsed.d.vk_mylist !== undefined) appState.myListCache = null;

    status.textContent =
      `Synced ${entries.length} item${entries.length > 1 ? "s" : ""} successfully!`;
    status.className = "sync-status success";
    syncMyListCount();
    if (appState.page === "mylist") showMyList();
    showToast("Data synced successfully!");
    setTimeout(() => {
      closeSyncModal();
      invalidateTasteProfile();
      buildContinueRow();
      buildTasteRow();
    }, 1500);
  } catch (e) {
    const msg =
      e.message === "Code not found or expired"
        ? "PIN not found or expired — try again"
        : e.message || "Sync failed";
    status.textContent = msg;
    status.className = "sync-status error";
  } finally {
    btn.disabled = false;
    btn.textContent = "Sync";
  }
}

(function wireSyncModal() {
  document.getElementById("sync-close").onclick = closeSyncModal;
  document.getElementById("sync-overlay").onclick = (e) => {
    if (e.target === e.currentTarget) closeSyncModal();
  };
  document
    .querySelectorAll(".sync-tab")
    .forEach((t) => (t.onclick = () => switchSyncTab(t.dataset.tab)));
  document.getElementById("sync-generate").onclick = generateSyncCode;
  document.getElementById("sync-import-btn").onclick = importSyncCode;
  const codeInput = document.getElementById("sync-import-code");
  const codeWrap = document.getElementById("sync-code-wrap");
  codeInput.oninput = () => {
    codeInput.value = codeInput.value.replace(/\D/g, "").slice(0, 6);
    codeWrap.classList.toggle("has-text", codeInput.value.length > 0);
  };
  document.getElementById("sync-code-clear").onclick = () => {
    codeInput.value = "";
    codeWrap.classList.remove("has-text");
    codeInput.focus();
  };
})();

function hideLoader() {
  document.getElementById("loader-screen")?.classList.add("hidden");
}
