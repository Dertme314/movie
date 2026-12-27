const SYNC_PLAYER_SOURCES = ["vidlink", "vidy", "mplayer", "vidsrc", "anipm"];
const PLAYER_EXPLICIT_KEY = "vk_player_explicit_v1";
// core.js reads these flags on boot; they keep an imported vk_player choice
// from being replaced by the one-time default migrations.
const PLAYER_DEFAULT_MIGRATED_KEY = "vk_player_default_vidlink_v1";
const PLAYER_VIDY_MIGRATED_KEY = "vk_player_default_vidy_v1";
const SYNC_ARRAY_LIMITS = {
  vk_hist: 30,
  vk_mylist: 100,
  vk_likes: 100,
};
const SYNC_STORAGE_ERROR =
  "Could not save data in this browser. Storage may be full or blocked.";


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
    "originalLanguage",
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
    !isOptionalText(value.releaseStatus, 40) ||
    !isOptionalText(value.originalLanguage, 12)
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
    if (key === "vk_player" || key === "vk_player_anime")
      return (
        typeof value === "string" &&
        SYNC_PLAYER_SOURCES.includes(value)
      );
    if (key.startsWith("vk_p_")) {
      progressCount++;
      return progressCount <= 5000 && isSyncProgress(key, value);
    }
    return false;
  });
}


function parseStoredJson(raw) {
  if (raw === null || raw === undefined) return undefined;
  try {
    return JSON.parse(raw);
  } catch (_) {
    return undefined;
  }
}


function syncItemKey(item) {
  if (!item || typeof item !== "object") return null;
  return `${item.type}:${item.id}`;
}


// Keep existing new-site data first and append old items that are not already
// present. Conflicting entries keep the new-site version; limits never trim
// data that was already stored.
function mergeSyncArray(existing, incoming, limit) {
  if (!Array.isArray(existing)) return incoming.slice(0, limit);
  const merged = existing.slice();
  if (merged.length >= limit) return merged;
  const seen = new Set();
  merged.forEach((item) => {
    const key = syncItemKey(item);
    if (key) seen.add(key);
  });
  for (const item of incoming) {
    if (merged.length >= limit) break;
    const key = syncItemKey(item);
    if (key && seen.has(key)) continue;
    if (key) seen.add(key);
    merged.push(item);
  }
  return merged;
}


function chooseProgressRaw(existingRaw, incomingValue) {
  const existing = parseStoredJson(existingRaw);
  if (!isRecord(existing)) return JSON.stringify(incomingValue);
  const existingAt = Number(existing.updatedAt) || 0;
  const incomingAt = Number(incomingValue.updatedAt) || 0;
  return incomingAt > existingAt ? JSON.stringify(incomingValue) : existingRaw;
}


function choosePlayerRaw(storage, existingRaw, incomingValue) {
  if (
    typeof existingRaw === "string" &&
    SYNC_PLAYER_SOURCES.includes(existingRaw)
  ) {
    const explicit = storage.getItem(PLAYER_EXPLICIT_KEY) === "1";
    // A stored vidy with no explicit-choice marker is usually just the
    // first-visit default, so let the imported old-site choice win. Any other
    // valid stored provider, or an explicit new-site choice, stays untouched.
    if (explicit || existingRaw !== "vidy") return existingRaw;
  }
  return String(incomingValue);
}


function buildSyncWrites(storage, data) {
  const plan = {};
  Object.entries(data).forEach(([key, value]) => {
    if (key === "vk_player") {
      const existingRaw = storage.getItem(key);
      plan[key] = choosePlayerRaw(storage, existingRaw, value);
      return;
    }
    if (key === "vk_player_anime") {
      // Any valid anime choice already stored on this device wins, the same
      // way the regular player choice does.
      const existingRaw = storage.getItem(key);
      plan[key] =
        typeof existingRaw === "string" &&
        SYNC_PLAYER_SOURCES.includes(existingRaw)
          ? existingRaw
          : String(value);
      return;
    }
    if (key.startsWith("vk_p_")) {
      const existingRaw = storage.getItem(key);
      plan[key] =
        existingRaw === null
          ? JSON.stringify(value)
          : chooseProgressRaw(existingRaw, value);
      return;
    }
    const limit = SYNC_ARRAY_LIMITS[key];
    const existingRaw = storage.getItem(key);
    const existing = parseStoredJson(existingRaw);
    if (existingRaw !== null && Array.isArray(existing)) {
      const merged = mergeSyncArray(existing, value, limit);
      plan[key] =
        merged.length === existing.length ? existingRaw : JSON.stringify(merged);
    } else {
      plan[key] = JSON.stringify(value.slice(0, limit));
    }
  });
  return plan;
}


// Validate, merge non-destructively with whatever is already on this origin,
// then write and read back every changed key. Any failure rolls the changed
// keys back so a partial import is never reported as success.
function applySyncPayload(storage, parsed) {
  if (!isValidSyncData(parsed)) {
    return { ok: false, error: "Invalid or unsupported sync data" };
  }
  if (
    !storage ||
    typeof storage.getItem !== "function" ||
    typeof storage.setItem !== "function" ||
    typeof storage.removeItem !== "function"
  ) {
    return { ok: false, error: SYNC_STORAGE_ERROR };
  }

  let plan;
  const writes = [];
  const before = new Map();
  try {
    plan = buildSyncWrites(storage, parsed.d);
    Object.entries(plan).forEach(([key, raw]) => writes.push([key, raw]));
    // Keep an imported player choice through the new site's first load.
    if (Object.prototype.hasOwnProperty.call(plan, "vk_player")) {
      writes.push([PLAYER_DEFAULT_MIGRATED_KEY, "1"]);
      writes.push([PLAYER_VIDY_MIGRATED_KEY, "1"]);
    }
    writes.forEach(([key]) => before.set(key, storage.getItem(key)));
  } catch (_) {
    return { ok: false, error: SYNC_STORAGE_ERROR };
  }

  const written = [];
  try {
    for (const [key, raw] of writes) {
      if (before.get(key) === raw) continue;
      storage.setItem(key, raw);
      if (storage.getItem(key) !== raw) {
        throw new Error("Storage write verification failed");
      }
      written.push(key);
    }
    return { ok: true, keys: Object.keys(plan) };
  } catch (_) {
    written
      .filter((key) => before.get(key) === null)
      .forEach((key) => {
        try {
          storage.removeItem(key);
        } catch (_) {}
      });
    written
      .filter((key) => before.get(key) !== null)
      .forEach((key) => {
        try {
          storage.setItem(key, before.get(key));
        } catch (_) {}
      });
    return { ok: false, error: SYNC_STORAGE_ERROR };
  }
}
