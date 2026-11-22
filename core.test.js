import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import vm from "node:vm";

const source = await readFile(new URL("./core.js", import.meta.url), "utf8");
const context = { location: { hostname: "example.com", protocol: "https:" } };
vm.runInNewContext(
  `${source}\nglobalThis.releaseChecks = { isReleased, isUnreleased, playbackStatus, isPlaybackBlocked, unavailableMessage };`,
  context,
);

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
