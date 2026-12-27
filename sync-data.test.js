import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("./sync-data.js", import.meta.url), "utf8");
const context = { URL };
vm.runInNewContext(
  `${source}\nglobalThis.helpers = { isValidSyncData, applySyncPayload };`,
  context,
);
const { isValidSyncData, applySyncPayload } = context.helpers;

function media(id, overrides = {}) {
  return {
    id: String(id),
    title: `Title ${id}`,
    type: "movie",
    poster: null,
    backdrop: null,
    desc: "",
    rating: "8.0",
    year: "2020",
    date: "2020-01-01",
    genreIds: [28],
    ...overrides,
  };
}

function progress(id, updatedAt, currentTime = 60) {
  return {
    id: String(id),
    mediaType: "movie",
    currentTime,
    duration: 100,
    progress: currentTime,
    updatedAt,
  };
}

function payload(d) {
  return { v: 1, t: Date.now(), d };
}

function makeStorage(initial = {}, hooks = {}) {
  const map = new Map(
    Object.entries(initial).map(([key, value]) => [
      key,
      typeof value === "string" ? value : JSON.stringify(value),
    ]),
  );
  let setCalls = 0;
  const storage = {
    getItem(key) {
      return map.has(key) ? map.get(key) : null;
    },
    setItem(key, value) {
      setCalls++;
      if (hooks.failAtSetCall === setCalls) {
        throw new Error("QuotaExceededError");
      }
      if (hooks.silentFail && hooks.silentFail(key)) return;
      map.set(key, String(value));
    },
    removeItem(key) {
      map.delete(key);
    },
  };
  return { map, storage };
}

test("validates sync payloads and rejects invalid providers or unknown keys", () => {
  assert.equal(isValidSyncData(payload({ vk_hist: [media(1)] })), true);
  assert.equal(
    isValidSyncData(payload({ vk_player: "vidlink" })),
    true,
  );
  assert.equal(isValidSyncData(payload({ vk_player: "evil" })), false);
  assert.equal(isValidSyncData(payload({ vk_player: "anipm" })), true);
  assert.equal(isValidSyncData(payload({ vk_player: "mplayer" })), true);
  assert.equal(isValidSyncData(payload({ vk_player_anime: "anipm" })), true);
  assert.equal(isValidSyncData(payload({ vk_player_anime: "evil" })), false);
  assert.equal(
    isValidSyncData(payload({ vk_hist: [media(1, { originalLanguage: "ja" })] })),
    true,
  );
  assert.equal(
    isValidSyncData(
      payload({ vk_hist: [media(1, { originalLanguage: "x".repeat(13) })] }),
    ),
    false,
  );
  assert.equal(isValidSyncData(payload({ vk_unknown: [] })), false);
  assert.equal(isValidSyncData(payload({ vk_hist: [media(1, { poster: "https://evil.test/x.jpg" })] })), false);
});

test("imports into an empty origin, including a raw player preference", () => {
  const { map, storage } = makeStorage();
  const incoming = payload({
    vk_hist: [media(1), media(2)],
    vk_player: "vidy",
    vk_p_movie_1: progress(1, 100, 45),
  });

  const result = applySyncPayload(storage, incoming);

  assert.equal(result.ok, true);
  assert.deepEqual([...result.keys].sort(), [
    "vk_hist",
    "vk_p_movie_1",
    "vk_player",
  ]);
  assert.equal(map.get("vk_player"), "vidy");
  assert.equal(map.get("vk_player_default_vidlink_v1"), "1");
  assert.equal(map.get("vk_player_default_vidy_v1"), "1");
  assert.deepEqual(JSON.parse(map.get("vk_hist")), incoming.d.vk_hist);
  assert.deepEqual(JSON.parse(map.get("vk_p_movie_1")), incoming.d.vk_p_movie_1);
});


test("sets the player-default flag only when a player choice is imported", () => {
  const { map, storage } = makeStorage();
  const withoutPlayer = applySyncPayload(storage, payload({ vk_hist: [media(1)] }));
  assert.equal(withoutPlayer.ok, true);
  assert.equal(map.has("vk_player_default_vidlink_v1"), false);
  assert.equal(map.has("vk_player_default_vidy_v1"), false);

  const withPlayer = applySyncPayload(storage, payload({ vk_player: "vidsrc" }));
  assert.equal(withPlayer.ok, true);
  assert.equal(map.get("vk_player"), "vidsrc");
  assert.equal(map.get("vk_player_default_vidlink_v1"), "1");
  assert.equal(map.get("vk_player_default_vidy_v1"), "1");
});


test("rolls back an import when the player-default flag cannot be saved", () => {
  const { map, storage } = makeStorage(
    {},
    { silentFail: (key) => key === "vk_player_default_vidlink_v1" },
  );

  const result = applySyncPayload(
    storage,
    payload({ vk_player: "vidsrc", vk_hist: [media(1)] }),
  );

  assert.equal(result.ok, false);
  assert.equal(map.has("vk_player"), false);
  assert.equal(map.has("vk_hist"), false);
  assert.equal(map.has("vk_player_default_vidlink_v1"), false);
});

test("prefers imported player choice over an untouched first-visit default", () => {
  const { map, storage } = makeStorage({
    vk_player: "vidy",
    vk_player_default_vidlink_v1: "1",
  });

  const result = applySyncPayload(storage, payload({ vk_player: "vidlink" }));

  assert.equal(result.ok, true);
  assert.equal(map.get("vk_player"), "vidlink");
  assert.equal(map.get("vk_player_default_vidy_v1"), "1");
});

test("keeps a player explicitly chosen on the new site", () => {
  const { map, storage } = makeStorage({
    vk_player: "vidlink",
    vk_player_explicit_v1: "1",
  });

  const result = applySyncPayload(storage, payload({ vk_player: "vidy" }));

  assert.equal(result.ok, true);
  assert.equal(map.get("vk_player"), "vidlink");
});

test("keeps an existing anime player choice and imports one into an empty origin", () => {
  const empty = makeStorage();
  const imported = applySyncPayload(
    empty.storage,
    payload({ vk_player_anime: "anipm", vk_player: "vidy" }),
  );
  assert.equal(imported.ok, true);
  assert.equal(empty.map.get("vk_player_anime"), "anipm");
  assert.equal(empty.map.get("vk_player"), "vidy");

  const existing = makeStorage({ vk_player_anime: "vidsrc" });
  const kept = applySyncPayload(
    existing.storage,
    payload({ vk_player_anime: "anipm" }),
  );
  assert.equal(kept.ok, true);
  assert.equal(existing.map.get("vk_player_anime"), "vidsrc");
});


test("merges with existing new-site data instead of overwriting it", () => {
  const existingHistoryRaw = JSON.stringify([
    media(1, { title: "New site wins" }),
  ]);
  const existingPlayerRaw = "vidsrc";
  const existingOldProgressRaw = JSON.stringify(progress(1, 200, 80));
  const { map, storage } = makeStorage({
    vk_hist: existingHistoryRaw,
    vk_mylist: [media(2, { title: "Existing list" })],
    vk_likes: [media(3, { ratingChoice: "dislike" })],
    vk_player: existingPlayerRaw,
    vk_p_movie_1: existingOldProgressRaw,
    vk_p_movie_2: progress(2, 100, 20),
    unrelated_key: "keep me",
  });

  const result = applySyncPayload(
    storage,
    payload({
      vk_hist: [
        media(1, { title: "Old site loses" }),
        media(4, { title: "Old history added" }),
      ],
      vk_mylist: [media(2), media(5)],
      vk_likes: [
        media(3, { ratingChoice: "love" }),
        media(6, { ratingChoice: "like" }),
      ],
      vk_player: "vidlink",
      vk_p_movie_1: progress(1, 100, 10),
      vk_p_movie_2: progress(2, 300, 70),
      vk_p_movie_3: progress(3, 50, 30),
    }),
  );

  assert.equal(result.ok, true);
  const history = JSON.parse(map.get("vk_hist"));
  assert.deepEqual(history.map((item) => item.id), ["1", "4"]);
  assert.equal(history[0].title, "New site wins");

  const myList = JSON.parse(map.get("vk_mylist"));
  assert.deepEqual(myList.map((item) => item.id), ["2", "5"]);

  const likes = JSON.parse(map.get("vk_likes"));
  assert.deepEqual(likes.map((item) => item.id), ["3", "6"]);
  assert.equal(likes[0].ratingChoice, "dislike");

  assert.equal(map.get("vk_player"), existingPlayerRaw);
  assert.equal(map.get("vk_p_movie_1"), existingOldProgressRaw);
  assert.deepEqual(
    JSON.parse(map.get("vk_p_movie_2")),
    progress(2, 300, 70),
  );
  assert.deepEqual(
    JSON.parse(map.get("vk_p_movie_3")),
    progress(3, 50, 30),
  );
  assert.equal(map.get("unrelated_key"), "keep me");
});

test("does not trim existing arrays that are already at or above the cap", () => {
  const existing = Array.from({ length: 100 }, (_, index) => media(index + 1));
  const existingRaw = JSON.stringify(existing);
  const { map, storage } = makeStorage({ vk_mylist: existingRaw });

  const result = applySyncPayload(
    storage,
    payload({ vk_mylist: [media(999)] }),
  );

  assert.equal(result.ok, true);
  assert.equal(map.get("vk_mylist"), existingRaw);
});

test("rolls back earlier writes when a later write fails", () => {
  const initialMylist = JSON.stringify([media(1)]);
  const { map, storage } = makeStorage(
    { vk_mylist: initialMylist },
    { failAtSetCall: 2 },
  );

  const result = applySyncPayload(
    storage,
    payload({
      vk_mylist: [media(2)],
      vk_likes: [media(3, { ratingChoice: "like" })],
    }),
  );

  assert.equal(result.ok, false);
  assert.match(result.error, /Could not save data/);
  assert.equal(map.get("vk_mylist"), initialMylist);
  assert.equal(map.has("vk_likes"), false);
});

test("detects a storage write that silently fails and rolls back", () => {
  const initialHistory = JSON.stringify([media(1)]);
  const { map, storage } = makeStorage(
    { vk_hist: initialHistory },
    { silentFail: (key) => key === "vk_likes" },
  );

  const result = applySyncPayload(
    storage,
    payload({
      vk_hist: [media(2)],
      vk_likes: [media(3, { ratingChoice: "like" })],
    }),
  );

  assert.equal(result.ok, false);
  assert.equal(map.get("vk_hist"), initialHistory);
  assert.equal(map.has("vk_likes"), false);
});

test("rejects invalid payloads without touching storage", () => {
  const initialMylist = JSON.stringify([media(1)]);
  const { map, storage } = makeStorage({ vk_mylist: initialMylist });

  const result = applySyncPayload(
    storage,
    payload({ vk_player: "not-a-provider" }),
  );

  assert.equal(result.ok, false);
  assert.match(result.error, /Invalid or unsupported/);
  assert.equal(map.get("vk_mylist"), initialMylist);
  assert.equal(map.size, 1);
});
