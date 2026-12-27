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

const MPLAYER_BASE = "https://mplayer.moviepluto.cc";

const ANIPM_BASE = "https://ani.pm";
const ANIME_PLAYER_KEY = "vk_player_anime";
const ANIPM_API_BASE = `${ANIPM_BASE}/api/partner/v1`;
const ANIPM_REQUEST_TIMEOUT_MS = 8000;
const ANIPM_CACHE_TTL = 7 * 24 * 60 * 60 * 1000;
const ANIPM_CACHE_PREFIX = "vk_anipm_v3:";
const ANIPM_SEARCH_LIMIT = 20;


const PROVIDERS = {
  vidlink: {
    label: "VidLink",
    origins: ["https://vidlink.pro", "https://www.vidlink.pro"],
    reportsPlayback: true,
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
    origins: ["https://vidy.st", "https://www.vidy.st"],
    reportsPlayback: true,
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
    origins: ["https://vidsrc.ru", "https://www.vidsrc.ru"],
    reportsPlayback: false,
    // VidSrc has no event API, so the parent bridges its saved timestamp via
    // MEDIA_DATA.
    resumeViaMessage: true,
    buildUrl({ type, id, season, episode, color }) {
      const c = color || "e50914";
      const brand = SITE_URL
        ? `&backbutton=${encodeURIComponent(SITE_URL)}${SITE_LOGO ? `&logo=${encodeURIComponent(SITE_LOGO)}` : ""}`
        : "";
      const query = `autoplay=true&colour=${c}&pausescreen=false${brand}`;
      if (type === "tv") {
        return `${VIDSRC_BASE}/tv/${id}/${season}/${episode}?${query}&autonextepisode=true`;
      }
      return `${VIDSRC_BASE}/movie/${id}?${query}`;
    },
  },
  mplayer: {
    label: "MPlayer",
    origins: [
      "https://mplayer.moviepluto.cc",
      "https://www.mplayer.moviepluto.cc",
    ],
    reportsPlayback: true,
    mplayer: true,
    buildUrl({ type, id, season, episode, progress }) {
      const params = ["autoplay=1"];
      if (type === "tv") params.push("autonext=1");
      if (progress > 5) params.push(`startAt=${Math.floor(progress)}`);
      const query = params.join("&");
      if (type === "tv") {
        return `${MPLAYER_BASE}/embed/tv/${encodeURIComponent(id)}/${encodeURIComponent(season)}/${encodeURIComponent(episode)}?${query}`;
      }
      return `${MPLAYER_BASE}/embed/movie/${encodeURIComponent(id)}?${query}`;
    },
  },
  anipm: {
    label: "Ani.pm",
    origins: ["https://ani.pm", "https://www.ani.pm"],
    reportsPlayback: true,
    animeOnly: true,
    anipm: true,
    allow:
      "autoplay; fullscreen; picture-in-picture; encrypted-media; screen-wake-lock",
    buildUrl({ anipmTarget, episode, progress, color, lang }) {
      if (!anipmTarget) return "";
      const idPath = anipmTarget.anilistId
        ? `ani/${encodeURIComponent(anipmTarget.anilistId)}`
        : anipmTarget.malId
          ? `mal/${encodeURIComponent(anipmTarget.malId)}`
          : "";
      if (!idPath) return "";
      // episodeOffset maps a TMDB episode to an Ani.pm episode number.
      // Positive values skip earlier seasons covered by one AniList entry;
      // negative values pick a later split-cour entry inside one TMDB season.
      const offset = Math.trunc(Number(anipmTarget.episodeOffset) || 0);
      const ep = Math.max(1, (Number(episode) || 1) + offset);
      const audio = lang || anipmTarget.lang || "sub";
      const c = color || "e50914";
      const start =
        Number(progress) > 5 ? `&start=${Math.floor(Number(progress))}` : "";
      return `${ANIPM_BASE}/embed/${idPath}/${ep}/${encodeURIComponent(audio)}?autoplay=1&autonext=1&episodes=1&color=${encodeURIComponent(c)}${start}`;
    },
  },
};

// Fallback queue: the selected player is always tried first, then the
// remaining providers in reliability order. Vidy leads for regular titles;
// anime starts with Ani.pm. VidSrc never posts PLAYER_EVENT updates, so it
// sits near the end and is left on screen for a manual tap instead of being
// auto-replaced; MPlayer is the last resort.
const PLAYER_FALLBACK_ORDER = ["vidy", "vidlink", "vidsrc", "mplayer"];

function nextProviderOrder(startSource, triedSources, options = {}) {
  const tried = new Set(Array.isArray(triedSources) ? triedSources : []);
  const order = [];
  const isAnime = options.isAnime === true;
  const add = (id) => {
    const provider = PROVIDERS[id];
    if (!provider || tried.has(id) || order.includes(id)) return;
    if (provider.animeOnly && !isAnime && id !== startSource) return;
    order.push(id);
  };
  add(startSource);
  const fallbackOrder =
    isAnime && PROVIDERS.anipm
      ? ["anipm", "vidy", "vidlink", "vidsrc", "mplayer"]
      : PLAYER_FALLBACK_ORDER;
  fallbackOrder.forEach(add);
  Object.keys(PROVIDERS).forEach(add);
  return order;
}

function providerAcceptsOrigin(providerId, origin) {
  const provider = PROVIDERS[providerId];
  if (!provider) return false;
  if (!provider.origins || !provider.origins.length) return true;
  return provider.origins.includes(origin);
}

// VidSrc reads resume state from its own origin's localStorage. Its page does
// listen for MEDIA_DATA messages and merges them into that store, so the parent
// primes the timestamp before the provider reads it on metadata load.
function buildVidSrcProgressPayload({
  id,
  type = "movie",
  title = "",
  season = 1,
  episode = 1,
  currentTime = 0,
  duration = 0,
}) {
  const watched = Math.max(0, Number(currentTime) || 0);
  const knownDuration = Number(duration) || 0;
  // TV resume is ignored by VidSrc when duration is falsy or >= 98% watched.
  const safeDuration =
    knownDuration > 0
      ? knownDuration
      : watched > 5
        ? Math.max(3600, watched * 2)
        : 1;
  const now = Date.now();
  const safeId = String(id);
  if (type === "tv") {
    const s = Number(season) || 1;
    const e = Number(episode) || 1;
    return {
      id: safeId,
      type: "tv",
      title: String(title || ""),
      progress: { watched: 0, total: 0, percent: 0 },
      show_progress: {
        [`s${s}e${e}`]: {
          season: s,
          episode: e,
          progress: { watched, duration: safeDuration },
          last_updated: now,
        },
      },
      last_season_watched: s,
      last_episode_watched: e,
      last_updated: now,
    };
  }
  return {
    id: safeId,
    type: "movie",
    title: String(title || ""),
    progress: { watched, duration: safeDuration },
    last_updated: now,
  };
}

function isAnimeItem(item) {
  if (!item) return false;
  const language = String(
    item.originalLanguage || item.original_language || "",
  ).toLowerCase();
  if (language !== "ja") return false;
  const genres = Array.isArray(item.genreIds)
    ? item.genreIds
    : Array.isArray(item.genre_ids)
      ? item.genre_ids
      : [];
  return genres.map(Number).includes(16);
}


// Ani.pm titles can carry a release tag ("[RAW] Chibi Maruko-chan") or a
// year suffix ("Doraemon (2005)") to tell two shows apart. Strip those
// before matching the name. The candidate year still breaks ties in scoring.
function cleanAnipmTitle(value) {
  let name = String(value || "").trim();
  let next = name
    .replace(/^\[[^\]]*\]\s*/, "")
    .replace(/\s*\(\d{4}\)\s*$/, "")
    .trim();
  while (next && next !== name) {
    name = next;
    next = name
      .replace(/^\[[^\]]*\]\s*/, "")
      .replace(/\s*\(\d{4}\)\s*$/, "")
      .trim();
  }
  return name;
}


function normalizeAnipmTitle(value) {
  return String(value || "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/['\u2019`]/g, "")
    .replace(/[^a-z0-9\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}


function anipmTitleSimilarity(a, b) {
  const x = normalizeAnipmTitle(a);
  const y = normalizeAnipmTitle(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  if (x.length < 2 || y.length < 2) return 0;
  const grams = new Map();
  for (let i = 0; i < x.length - 1; i++) {
    const gram = x.slice(i, i + 2);
    grams.set(gram, (grams.get(gram) || 0) + 1);
  }
  let overlap = 0;
  for (let i = 0; i < y.length - 1; i++) {
    const gram = y.slice(i, i + 2);
    const count = grams.get(gram) || 0;
    if (count > 0) {
      overlap++;
      if (count === 1) grams.delete(gram);
      else grams.set(gram, count - 1);
    }
  }
  return (2 * overlap) / (x.length - 1 + (y.length - 1));
}


function anipmEpisodeTotal(candidate) {
  const raw =
    candidate && typeof candidate.episodes === "object"
      ? candidate.episodes.total
      : candidate?.episodes;
  const total = Number(raw);
  return total > 0 ? total : null;
}


const ANIPM_TV_FORMATS = new Set(["tv", "ona"]);
const ANIPM_ORDINAL_SEASONS = {
  second: 2,
  third: 3,
  fourth: 4,
  fifth: 5,
  sixth: 6,
  seventh: 7,
  eighth: 8,
  ninth: 9,
  tenth: 10,
};


// Pulls the season/part markers out of an Ani.pm title. "Season 3 Part 2",
// "5th Season", "Final Season Part 1" all describe which part of a show an
// entry covers, and the remaining core title must still be the same show.
function anipmTitleInfo(value) {
  const name = normalizeAnipmTitle(cleanAnipmTitle(value));
  let season = null;
  let match = name.match(/\bseason\s+(\d{1,2})\b/);
  if (match) season = Number(match[1]);
  if (season === null) {
    match = name.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+season\b/);
    if (match) season = Number(match[1]);
  }
  if (season === null) {
    match = name.match(
      /\b(second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/,
    );
    if (match) season = ANIPM_ORDINAL_SEASONS[match[1]];
  }
  let part = null;
  match = name.match(/\bpart\s+(\d{1,2})\b/);
  if (match) part = Number(match[1]);
  if (part === null) {
    match = name.match(/\b(\d{1,2})(?:st|nd|rd|th)\s+part\b/);
    if (match) part = Number(match[1]);
  }
  const finalSeason = /\bfinal season\b/.test(name);
  const core = name
    .replace(/\b(?:the\s+)?final season\b/g, " ")
    .replace(/\bseason\s+\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\s+season\b/g, " ")
    .replace(
      /\b(?:second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth)\s+season\b/g,
      " ",
    )
    .replace(/\bpart\s+\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\s+part\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const labelTitle = name
    .replace(/\bpart\s+\d{1,2}\b/g, " ")
    .replace(/\b\d{1,2}(?:st|nd|rd|th)\s+part\b/g, " ")
    .replace(/\bthe\s+final season\b/g, "final season")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^the\s+/, "")
    .replace(/\s+tv$/, "");
  return { name, season, part, finalSeason, core, labelTitle };
}


function anipmAllowedTvCandidate(candidate) {
  return ANIPM_TV_FORMATS.has(
    String((candidate && candidate.format) || "").toLowerCase(),
  );
}


function anipmBaseTitles(title) {
  const full = normalizeAnipmTitle(title);
  const short = normalizeAnipmTitle(
    String(title || "").split(/:\s+/)[0] || "",
  );
  return Array.from(
    new Set([full, short].filter((name) => name.length >= 2)),
  );
}


function anipmCoreMatchesBase(core, ctx) {
  const base = normalizeAnipmTitle(ctx.title);
  if (!core || !base) return false;
  if (core === base) return true;
  return anipmTitleSimilarity(core, base) >= 0.92;
}


function anipmSeasonLabel(seasonName) {
  const name = normalizeAnipmTitle(seasonName);
  if (!name || /^season\s+\d+$/.test(name)) return "";
  return name.replace(/^the\s+/, "").trim();
}


// Matches a TMDB season name ("The Final Season", "Mugen Train Arc", ...)
// against a title that carries no season number. Both the full title and the
// part before a colon are tried, so "Demon Slayer: Entertainment District Arc"
// matches TMDB's "Demon Slayer: Kimetsu no Yaiba" season 3.
function anipmLabelMatches(info, ctx) {
  const label = anipmSeasonLabel(ctx.seasonName);
  if (!label || !info || !info.labelTitle) return false;
  return anipmBaseTitles(ctx.title).some((base) => {
    const variant = `${base} ${label}`.replace(/\s+/g, " ").trim();
    if (info.labelTitle === variant) return true;
    return anipmTitleSimilarity(info.labelTitle, variant) >= 0.93;
  });
}


function anipmCandidateInfo(candidate) {
  if (!candidate) return null;
  const info = anipmTitleInfo(candidate.title || candidate.nativeTitle || "");
  return info.name ? info : null;
}


function anipmMatchesSeason(candidate, ctx = {}) {
  if (!candidate || ctx.type === "movie") return false;
  const season = Math.max(1, Number(ctx.season) || 1);
  if (season <= 1) return false;
  if (!anipmAllowedTvCandidate(candidate)) return false;
  const info = anipmCandidateInfo(candidate);
  if (!info) return false;
  if (info.season !== null) {
    return info.season === season && anipmCoreMatchesBase(info.core, ctx);
  }
  return anipmLabelMatches(info, ctx);
}


// Used for movies and for choosing one entry when several same-name shows
// exist (for example an older adaptation and a remake).
function scoreAnipmCandidate(candidate, ctx = {}) {
  if (!candidate) return -Infinity;
  const base = normalizeAnipmTitle(ctx.title);
  if (!base) return -Infinity;
  const format = String(candidate.format || "").toLowerCase();
  const movieTarget = ctx.type === "movie";
  if (movieTarget && format !== "movie") return -Infinity;
  if (!movieTarget && !anipmAllowedTvCandidate(candidate)) return -Infinity;
  const names = [candidate.title, candidate.nativeTitle]
    .map(cleanAnipmTitle)
    .map(normalizeAnipmTitle)
    .filter(Boolean);
  if (!names.length) return -Infinity;
  let titleScore = 0;
  for (const name of names) {
    if (name === base) titleScore = Math.max(titleScore, 110);
    else {
      const similarity = anipmTitleSimilarity(name, base);
      if (similarity >= 0.78) titleScore = Math.max(titleScore, similarity * 100);
    }
  }
  if (titleScore < 60) return -Infinity;
  let score = titleScore + 10;
  const targetYear = Number(ctx.year) || 0;
  const candidateYear = Number(candidate.year) || 0;
  if (targetYear && candidateYear) {
    const diff = Math.abs(targetYear - candidateYear);
    if (diff === 0) score += 35;
    else if (diff === 1) score += 24;
    else if (diff === 2) score += 8;
    else score -= Math.min(90, (diff - 2) * 14);
  }
  const targetEpisodes = Number(ctx.episodeCount) || 0;
  const candidateEpisodes = anipmEpisodeTotal(candidate);
  if (targetEpisodes && candidateEpisodes) {
    if (candidateEpisodes === targetEpisodes) score += 16;
    else if (candidateEpisodes >= targetEpisodes) score += 4;
  }
  return score;
}


function buildAnipmTarget(candidate, episodeOffset = 0) {
  if (!candidate) return null;
  if (!candidate.anilistId && !candidate.malId) return null;
  return {
    anilistId: candidate.anilistId || null,
    malId: candidate.malId || null,
    title: candidate.title || "",
    format: candidate.format || "",
    year: candidate.year || null,
    totalEpisodes: anipmEpisodeTotal(candidate),
    episodeOffset: Math.trunc(Number(episodeOffset) || 0),
    lang: "sub",
  };
}


function anipmMappedEpisode(target, episode) {
  const offset = Math.trunc(Number(target && target.episodeOffset) || 0);
  return Math.max(1, (Number(episode) || 1) + offset);
}


function anipmTargetForEpisode(candidate, episodeOffset, ctx, episode, extra = {}) {
  const target = buildAnipmTarget(candidate, episodeOffset);
  if (!target) return null;
  const mapped = anipmMappedEpisode(target, episode);
  if (mapped < 1) return null;
  // Never point the embed at an episode the Ani.pm entry does not have.
  if (target.totalEpisodes && mapped > target.totalEpisodes) return null;
  target.seasonEpisodeCount = Number(ctx.episodeCount) || null;
  if (extra.spansSeasons && Array.isArray(extra.seasons)) {
    const list = extra.seasons
      .filter((entry) => Number(entry.season_number) > 0)
      .sort((a, b) => Number(a.season_number) - Number(b.season_number))
      .map((entry) => ({
        season: Number(entry.season_number),
        episodes: Number(entry.episode_count) || 0,
      }));
    if (list.length) {
      target.spansSeasons = true;
      target.tmdbSeasons = list;
    }
  }
  return target;
}


function anipmCumulativeTarget(candidates, ctx, episode) {
  let offset = 0;
  for (const candidate of candidates) {
    const total = anipmEpisodeTotal(candidate) || 0;
    if (total > 0 && episode > offset && episode <= offset + total) {
      // Later split-cour entries start their own episode 1 partway through
      // this TMDB season.
      return anipmTargetForEpisode(candidate, -offset, ctx, episode);
    }
    if (total > 0) offset += total;
  }
  return null;
}


function anipmCompareSeasonEntries(a, b) {
  const yearA = Number(a.year) || 9999;
  const yearB = Number(b.year) || 9999;
  if (yearA !== yearB) return yearA - yearB;
  const partA = Number(a.part) || 0;
  const partB = Number(b.part) || 0;
  if (partA !== partB) return partA - partB;
  return (anipmEpisodeTotal(b.candidate) || 0) - (anipmEpisodeTotal(a.candidate) || 0);
}


// Resolves a TMDB season + episode to one Ani.pm entry and episode number.
// Season-specific entries must carry the same season number (or the same
// season/arc name) as TMDB, and the mapped episode must exist in the entry.
function anipmResolveTvTarget(candidates, ctx, seasons) {
  const s = Math.max(1, Number(ctx.season) || 1);
  const episode = Math.max(1, Number(ctx.episode) || 1);
  const seasonEntries = [];
  const baseEntries = [];
  const seen = new Set();
  for (const candidate of candidates || []) {
    if (!candidate || !anipmAllowedTvCandidate(candidate)) continue;
    const info = anipmCandidateInfo(candidate);
    if (!info) continue;
    const id =
      candidate.anilistId || (candidate.malId ? `mal-${candidate.malId}` : "");
    if (id && seen.has(id)) continue;
    let isSeasonEntry = false;
    if (info.season !== null) {
      // An explicit "Season N" / "Nth Season" must equal the TMDB season.
      isSeasonEntry = info.season === s && anipmCoreMatchesBase(info.core, ctx);
    } else if (anipmLabelMatches(info, ctx)) {
      // "Final Season Part 1" or "Entertainment District Arc" style entries.
      isSeasonEntry = true;
    }
    if (isSeasonEntry) {
      if (id) seen.add(id);
      seasonEntries.push({
        candidate,
        part: info.part,
        year: Number(candidate.year) || 0,
      });
      continue;
    }
    // A base title entry (no season number, no season-name match). Only these
    // can represent a whole show or its split-cour parts.
    if (info.season === null && anipmCoreMatchesBase(info.core, ctx)) {
      if (id) seen.add(id);
      baseEntries.push({
        candidate,
        part: info.part,
        finalSeason: info.finalSeason,
        year: Number(candidate.year) || 0,
      });
    }
  }
  seasonEntries.sort(anipmCompareSeasonEntries);

  if (s === 1) {
    const ordered = seasonEntries
      .concat(baseEntries)
      .sort(anipmCompareSeasonEntries);
    if (!ordered.length) return null;
    if (ordered.length === 1) {
      const entry = ordered[0];
      const total = anipmEpisodeTotal(entry.candidate) || 0;
      const spans =
        Boolean(ctx.hasMoreSeasons) && total > (Number(ctx.episodeCount) || 0);
      return anipmTargetForEpisode(entry.candidate, 0, ctx, episode, {
        spansSeasons: spans,
        seasons,
      });
    }
    // Several entries share the season-1 title: treat them as one split-cour
    // season only when they are close in time and add up to the TMDB length.
    const years = ordered
      .map((entry) => entry.year)
      .filter((year) => year > 0);
    const yearsClose =
      years.length < 2 || Math.max(...years) - Math.min(...years) <= 2;
    const sum = ordered.reduce(
      (total, entry) => total + (anipmEpisodeTotal(entry.candidate) || 0),
      0,
    );
    const knownTotal = Number(ctx.episodeCount) || 0;
    const splitCour =
      yearsClose &&
      (knownTotal > 0
        ? sum === knownTotal
        : ordered.some((entry) => entry.part != null));
    if (splitCour) {
      return anipmCumulativeTarget(
        ordered.map((entry) => entry.candidate),
        ctx,
        episode,
      );
    }
    // Otherwise this is a remake or another same-name show: pick the single
    // best match and never merge their episodes.
    const best = ordered
      .map((entry) => ({
        entry,
        score: scoreAnipmCandidate(entry.candidate, ctx),
      }))
      .filter((item) => Number.isFinite(item.score))
      .sort((a, b) => b.score - a.score)[0];
    if (!best) return null;
    return anipmTargetForEpisode(best.entry.candidate, 0, ctx, episode);
  }

  if (seasonEntries.length) {
    return anipmCumulativeTarget(
      seasonEntries.map((entry) => entry.candidate),
      ctx,
      episode,
    );
  }

  // One AniList entry can cover several TMDB seasons. Offset by the episodes
  // of the earlier TMDB seasons and require the mapped episode to exist.
  const baseSingle = baseEntries
    .filter((entry) => entry.part == null && !entry.finalSeason)
    .sort(anipmCompareSeasonEntries);
  if (!baseSingle.length) return null;
  const offset = Array.isArray(seasons)
    ? seasons
        .filter((entry) => Number(entry.season_number) < s)
        .reduce(
          (total, entry) => total + (Number(entry.episode_count) || 0),
          0,
        )
    : 0;
  const covering = baseSingle.filter((entry) => {
    const total = anipmEpisodeTotal(entry.candidate) || 0;
    return total >= offset + episode;
  });
  if (!covering.length) return null;
  const firstYear = Number(ctx.firstYear) || 0;
  covering.sort((a, b) => {
    const ya = a.year || 9999;
    const yb = b.year || 9999;
    const da = firstYear ? Math.abs(ya - firstYear) : ya;
    const db = firstYear ? Math.abs(yb - firstYear) : yb;
    if (da !== db) return da - db;
    return ya - yb;
  });
  return anipmTargetForEpisode(covering[0].candidate, offset, ctx, episode, {
    spansSeasons: true,
    seasons,
  });
}


// Converts an Ani.pm episode number (from episodechange / auto-next) back to
// the TMDB season and episode that the app saves and shows in the URL.
function mapAnipmEpisodeToTmdb(target, embedEpisode, currentSeason = 1) {
  const raw = Math.trunc(Number(embedEpisode) || 0);
  if (raw < 1 || !target) return null;
  const total = Number(target.totalEpisodes) || 0;
  if (total && raw > total) return null;
  if (
    target.spansSeasons &&
    Array.isArray(target.tmdbSeasons) &&
    target.tmdbSeasons.length
  ) {
    let remaining = raw;
    for (const entry of target.tmdbSeasons) {
      const episodes = Number(entry.episodes) || 0;
      if (episodes <= 0) continue;
      if (remaining <= episodes) {
        return { season: Number(entry.season) || 1, episode: remaining };
      }
      remaining -= episodes;
    }
    return null;
  }
  const offset = Math.trunc(Number(target.episodeOffset) || 0);
  const episode = raw - offset;
  if (episode < 1) return null;
  const max = Number(target.seasonEpisodeCount) || 0;
  if (max && episode > max) return null;
  return { season: Math.max(1, Number(currentSeason) || 1), episode };
}


function readAnipmCachedTarget(key) {
  const raw = safeStorageGet(key);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (
      !parsed ||
      !parsed.target ||
      !parsed.ts ||
      Date.now() - parsed.ts > ANIPM_CACHE_TTL
    ) {
      safeStorageRemove(key);
      return null;
    }
    return parsed.target;
  } catch (_) {
    safeStorageRemove(key);
    return null;
  }
}


function writeAnipmCachedTarget(key, target) {
  if (!target) return;
  safeStorageSet(key, JSON.stringify({ target, ts: Date.now() }));
}


async function fetchAnipmTitles(query) {
  const q = String(query || "").trim();
  if (!q) return [];
  const controller =
    typeof AbortController === "function" ? new AbortController() : null;
  const timer = controller
    ? setTimeout(() => controller.abort(), ANIPM_REQUEST_TIMEOUT_MS)
    : null;
  try {
    const url = `${ANIPM_API_BASE}/titles?q=${encodeURIComponent(q)}&limit=${ANIPM_SEARCH_LIMIT}`;
    const response = await fetch(url, {
      headers: { Accept: "application/json" },
      signal: controller ? controller.signal : undefined,
    });
    if (!response.ok) throw new Error(`ani.pm ${response.status}`);
    const json = await response.json();
    return Array.isArray(json && json.data) ? json.data : [];
  } finally {
    if (timer) clearTimeout(timer);
  }
}


async function resolveAnipmTarget(item, season = 1, episode = 1) {
  if (!isAnimeItem(item)) return null;
  const type = item.type === "tv" ? "tv" : "movie";
  const s = type === "tv" ? Math.max(1, Number(season) || 1) : 1;
  const e = type === "tv" ? Math.max(1, Number(episode) || 1) : 1;
  const cacheKey = `${ANIPM_CACHE_PREFIX}${type}:${item.id}:s${s}:e${e}`;
  const cached = readAnipmCachedTarget(cacheKey);
  if (cached) return cached;

  let seasons = null;
  let targetSeason = null;
  if (type === "tv") {
    try {
      const det = await tmdb(`/tv/${item.id}`);
      seasons = (det.seasons || [])
        .filter((entry) => Number(entry.season_number) > 0)
        .sort(
          (a, b) => Number(a.season_number) - Number(b.season_number),
        );
      targetSeason =
        seasons.find((entry) => Number(entry.season_number) === s) || null;
    } catch (_) {}
  }

  const seasonName = targetSeason?.name || "";
  const seasonYear = targetSeason?.air_date
    ? Number(String(targetSeason.air_date).slice(0, 4)) || null
    : null;
  const itemYear =
    Number(item.year) || Number(String(item.date || "").slice(0, 4)) || null;
  const firstSeasonYear = seasons && seasons[0] && seasons[0].air_date
    ? Number(String(seasons[0].air_date).slice(0, 4)) || null
    : null;
  const year =
    type === "movie"
      ? itemYear
      : s === 1
        ? itemYear || seasonYear
        : seasonYear;
  const ctx = {
    title: item.title || "",
    season: s,
    episode: e,
    seasonName,
    year,
    type,
    firstYear: itemYear || firstSeasonYear,
    hasMoreSeasons: Boolean(seasons && seasons.length > 1),
    episodeCount: targetSeason ? Number(targetSeason.episode_count) || 0 : 0,
  };

  const queries = [];
  if (type === "movie" || s <= 1) {
    queries.push(item.title || "");
  } else {
    const cleanSeasonName = String(seasonName || "").trim();
    if (cleanSeasonName && !/^season\s+\d+$/i.test(cleanSeasonName)) {
      queries.push(`${item.title} ${cleanSeasonName}`);
    }
    queries.push(`${item.title} Season ${s}`);
    queries.push(item.title || "");
  }
  const shortTitle = String(item.title || "").split(/:\s+/)[0]?.trim();
  if (
    shortTitle &&
    shortTitle.length >= 3 &&
    normalizeAnipmTitle(shortTitle) !== normalizeAnipmTitle(item.title)
  ) {
    queries.push(shortTitle);
  }
  const uniqueQueries = Array.from(
    new Set(queries.map((query) => String(query).trim()).filter(Boolean)),
  );

  // Run the queries together so a slow or unreachable Ani.pm adds at most
  // one request timeout before the player falls back to another provider.
  const resultLists = await Promise.all(
    uniqueQueries.map((query) => fetchAnipmTitles(query).catch(() => [])),
  );
  const candidates = [];
  const seenIds = new Set();
  for (const results of resultLists) {
    for (const candidate of results) {
      const id =
        candidate.anilistId || (candidate.malId ? `mal-${candidate.malId}` : "");
      if (!id || seenIds.has(id)) continue;
      seenIds.add(id);
      candidates.push(candidate);
    }
  }
  if (!candidates.length) return null;

  let target = null;
  if (type === "movie") {
    const scored = candidates
      .map((candidate) => ({
        candidate,
        score: scoreAnipmCandidate(candidate, ctx),
      }))
      .filter((entry) => entry.score >= 95)
      .sort((a, b) => b.score - a.score);
    if (scored.length) {
      const best = scored[0].candidate;
      target = anipmTargetForEpisode(best, 0, ctx, 1);
    }
  } else {
    target = anipmResolveTvTarget(candidates, ctx, seasons);
  }

  if (target) writeAnipmCachedTarget(cacheKey, target);
  return target;
}


function pickRuntime(data, type) {
  if (!data) return null;
  if (type === "tv") {
    const first = Array.isArray(data.episode_run_time)
      ? Number(data.episode_run_time[0])
      : 0;
    if (first > 0) return first;
    const latest =
      Number(data.last_episode_to_air && data.last_episode_to_air.runtime) ||
      Number(data.next_episode_to_air && data.next_episode_to_air.runtime) ||
      0;
    return latest > 0 ? latest : null;
  }
  const runtime = Number(data.runtime);
  return runtime > 0 ? runtime : null;
}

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
  mountTimer: null,
  healthTimer: null,
  statusTimer: null,
  attemptToken: 0,
  triedSources: [],
  status: "idle",
  autoSwitched: false,
  resumeTimers: [],
  lastEmbedSaveAt: 0,
};


const DEFAULT_PLAYER_SOURCE = "vidy";

function resolvePlayerSource() {
  // Set here on first boot, or by sync-data.js when a player choice is imported.
  const migrated = safeStorageGet("vk_player_default_vidlink_v1");
  if (!migrated) {
    safeStorageSet("vk_player_default_vidlink_v1", "1");
    safeStorageSet("vk_player_default_vidy_v1", "1");
    safeStorageSet("vk_player", DEFAULT_PLAYER_SOURCE);
    return DEFAULT_PLAYER_SOURCE;
  }
  const stored = safeStorageGet("vk_player");
  const explicit = safeStorageGet("vk_player_explicit_v1") === "1";
  // VidLink used to be the untouched default. Move those devices to Vidy
  // once, but keep VidLink when it was picked on purpose.
  if (!safeStorageGet("vk_player_default_vidy_v1")) {
    safeStorageSet("vk_player_default_vidy_v1", "1");
    if (!explicit && (!stored || stored === "vidlink")) {
      safeStorageSet("vk_player", DEFAULT_PLAYER_SOURCE);
      return DEFAULT_PLAYER_SOURCE;
    }
  }
  if (stored && PROVIDERS[stored] && !PROVIDERS[stored].animeOnly) return stored;
  // A saved Ani.pm choice only applies to anime. Keep it as the anime
  // preference and use the regular default for everything else.
  if (stored === "anipm" && PROVIDERS.anipm) {
    if (!safeStorageGet(ANIME_PLAYER_KEY)) safeStorageSet(ANIME_PLAYER_KEY, "anipm");
  }
  safeStorageSet("vk_player", DEFAULT_PLAYER_SOURCE);
  return DEFAULT_PLAYER_SOURCE;
}


function resolveAnimePlayerSource() {
  const stored = safeStorageGet(ANIME_PLAYER_KEY);
  if (stored && PROVIDERS[stored]) return stored;
  return PROVIDERS.anipm ? "anipm" : DEFAULT_PLAYER_SOURCE;
}

playerState.source = resolvePlayerSource();


function providerLabel() {
  return (PROVIDERS[playerState.source] || PROVIDERS.vidy || PROVIDERS.vidlink).label;
}
// pls dont steal my api key, i worked hard for it technically this was supposed to be delete a while ago but i still need it for testing so i guess ill leave it here for now
// if your reading this and want to use it for your own project, please get your own key from TMDB, its free and easy to do so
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
    title: "Top 10 Today",
    endpoint: "/trending/all/week",
    mediaType: "all",
    layout: "ranked",
    // Maximum number of ranked titles shown at once. Extra trending titles
    // fill gaps left by the hero duplicate or the Movies/TV tab filter.
    limit: 10,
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
    // TMDB's raw /tv/popular is dominated by daily news, soaps and talk
    // shows. A consensus vote floor plus excluding those genres keeps
    // long-running favorites (The Simpsons, Grey's Anatomy) as well as
    // current hits, without the daytime/news noise.
    endpoint:
      "/discover/tv?sort_by=popularity.desc&vote_count.gte=500&without_genres=10763,10764,10766,10767",
    mediaType: "tv",
    randomPage: false,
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
    id: "anime-tv",
    title: "Anime Series",
    // Genre 16 alone also returns Western animation (The Simpsons,
    // Family Guy, Gumball). Restrict to Japanese-original animation so
    // real anime stays while Western animated shows are excluded.
    endpoint:
      "/discover/tv?with_genres=16&with_original_language=ja&sort_by=popularity.desc&vote_count.gte=20",
    mediaType: "tv",
    randomPage: false,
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
    id: "crime-tv",
    title: "Crime TV Shows",
    endpoint:
      "/discover/tv?with_genres=80&sort_by=popularity.desc&vote_count.gte=50",
    mediaType: "tv",
  },
];


const GENRE_MAP = {};
// TMDB uses different genre ids for some movie/TV equivalents (Action,
// Adventure, Sci-Fi/Fantasy, War). Resolve the right id for each endpoint.
const MOVIE_GENRE_IDS = new Set([
  "12", "14", "16", "18", "27", "28", "35", "36", "37", "53", "80", "99",
  "878", "9648", "10402", "10749", "10751", "10752", "10770",
]);
const TV_GENRE_IDS = new Set([
  "16", "18", "35", "37", "80", "99", "9648", "10751", "10759", "10762",
  "10763", "10764", "10765", "10766", "10767", "10768",
]);
const TV_GENRE_FOR_MOVIE = {
  12: "10759", // Adventure
  14: "10765", // Fantasy
  28: "10759", // Action
  878: "10765", // Science Fiction
  10752: "10768", // War
};
const MOVIE_GENRE_FOR_TV = {
  10759: "28", // Action & Adventure
  10765: "878", // Sci-Fi & Fantasy
  10768: "10752", // War & Politics
};


function genreTargets(genreId) {
  const id = String(genreId);
  const movieId = MOVIE_GENRE_IDS.has(id)
    ? id
    : MOVIE_GENRE_FOR_TV[id] || null;
  const tvId = TV_GENRE_IDS.has(id) ? id : TV_GENRE_FOR_MOVIE[id] || null;
  return { movieId, tvId };
}


const appState = {
  page: "home",
  hero: null,
  heroRequest: 0,
  heroPool: [],
  heroPoolFromTaste: false,
  heroIndex: -1,
  detailItem: null,
  detailSeason: null,
  trending: null,
  myListCache: null,
};


const searchState = {
  suggestTimer: null,
  filter: null,
  query: "",
  page: 1,
  filterPaging: 1,
  items: [],
  type: "all",
  sort: "rating",
  fetchingMore: false,
  hasMore: true,
  requestId: 0,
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


// The ranked row needs 10 visible titles after removing the hero duplicate and
// filtering to the active Movies/TV tab. One extra candidate per type covers
// the hero, and extra trending pages fill days when one type dominates page 1.
const TRENDING_PAGE_BATCH = 2;
const TRENDING_MAX_PAGES = 10;


function trendingCountsByType(items) {
  let movie = 0;
  let tv = 0;
  for (const item of items || []) {
    const type = item && item.media_type;
    if (type === "movie") movie++;
    else if (type === "tv") tv++;
  }
  return { movie, tv };
}


async function fetchTrendingCandidateData(
  endpoint,
  minPerType,
  maxPages = TRENDING_MAX_PAGES,
) {
  const required = Math.max(1, Number(minPerType) || 11);
  const first = await tmdb(endpoint, { page: 1 });
  const merged = [];
  const seen = new Set();
  const append = (results) => {
    for (const item of results || []) {
      const type = item && item.media_type;
      if (type !== "movie" && type !== "tv") continue;
      const key = `${type}_${item.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      merged.push(item);
    }
  };
  append(first && first.results);
  const totalPages = Math.max(1, Number(first && first.total_pages) || 1);
  const lastPage = Math.min(maxPages, totalPages);
  let nextPage = 2;
  while (nextPage <= lastPage) {
    const counts = trendingCountsByType(merged);
    if (counts.movie >= required && counts.tv >= required) break;
    const pages = [];
    for (
      let page = nextPage;
      page < nextPage + TRENDING_PAGE_BATCH && page <= lastPage;
      page++
    ) {
      pages.push(page);
    }
    const batch = await Promise.allSettled(
      pages.map((page) => tmdb(endpoint, { page })),
    );
    let loaded = false;
    for (const result of batch) {
      if (
        result.status === "fulfilled" &&
        result.value &&
        Array.isArray(result.value.results)
      ) {
        loaded = true;
        append(result.value.results);
      }
    }
    nextPage += pages.length;
    if (!loaded) break;
  }
  return { ...first, results: merged };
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
  const vids = (data?.videos?.results || data?.results || []).filter(
    (v) => v.site === "YouTube",
  );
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
    posterLarge: item.poster_path ? `${IMG}/w780${item.poster_path}` : null,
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
    originalLanguage: item.original_language || item.originalLanguage || null,
    popularity: item.popularity || 0,
    voteCount: Number(item.vote_count) || 0,
    releaseInfo: pickReleaseInfo(item, mt),
    runtime: pickRuntime(item, mt),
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
  const tvDuplicates = new Set([
    "Action & Adventure",
    "Sci-Fi & Fantasy",
    "War & Politics",
  ]);
  genres.forEach(([id, name]) => {
    if (name === "Western" || name === "Westerns" || tvDuplicates.has(name))
      return;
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
    originalLanguage: item.originalLanguage || "",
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
    originalLanguage: item.originalLanguage || "",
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


// Sync payload validation, merge planning and verified writes live in sync-data.js.
