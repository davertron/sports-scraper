import { test } from "node:test";
import assert from "node:assert/strict";
import type { Game } from "../../types.ts";
import { FEEDS } from "../feeds.ts";
import type { FeedId, ScrapeStatus } from "../feeds.ts";
import { scrapeFeeds } from "../scrapeFeeds.ts";
import type { Scrapers } from "../scrapeFeeds.ts";

const NOW = Date.parse("2026-12-26T05:00:00Z");
const YESTERDAY = NOW - 24 * 60 * 60 * 1000;

function makeGame(sourceId: string): Game {
  return { eventStartTime: NOW, eventEndTime: NOW, rink: "", opponent: "", score: "", team: "", sourceId };
}

// One fresh game per feed, except the given feeds, which fail.
function makeScrapers(failing: FeedId[] = []): Scrapers {
  return Object.fromEntries(FEEDS.map(feed => [feed.id, async () => {
    if (failing.includes(feed.id)) throw new Error("site is down");
    return [makeGame(`${feed.sourceIdPrefix}new`)];
  }])) as Scrapers;
}

const previous = {
  loadGames: async () => FEEDS.map(feed => makeGame(`${feed.sourceIdPrefix}old`)),
  loadStatus: async (): Promise<ScrapeStatus> => ({
    "druckerman-cairns": { ok: true, lastAttempt: YESTERDAY, lastSuccess: YESTERDAY },
  }),
};

test("scrapeFeeds doesn't need previous data when every feed works", async () => {
  const unavailable = async () => { throw new Error("should not be called"); };
  const { games, status, failed } = await scrapeFeeds(makeScrapers(), { loadGames: unavailable, loadStatus: unavailable }, NOW);

  assert.deepEqual(games.map(g => g.sourceId), FEEDS.map(f => `${f.sourceIdPrefix}new`));
  assert.deepEqual(failed, []);
  for (const feed of FEEDS) {
    assert.deepEqual(status[feed.id], { ok: true, lastAttempt: NOW, lastSuccess: NOW });
  }
});

test("scrapeFeeds keeps a failed feed's own old games and last-scraped time, and updates the rest", async () => {
  const { games, status, failed } = await scrapeFeeds(makeScrapers(["druckerman-cairns"]), previous, NOW);

  assert.deepEqual(
    games.map(g => g.sourceId),
    FEEDS.map(f => `${f.sourceIdPrefix}${f.id === "druckerman-cairns" ? "old" : "new"}`),
  );
  assert.deepEqual(failed, ["druckerman-cairns"]);
  assert.deepEqual(status["druckerman-cairns"], { ok: false, lastAttempt: NOW, lastSuccess: YESTERDAY });
  assert.deepEqual(status["ice-pack"], { ok: true, lastAttempt: NOW, lastSuccess: NOW });
});

test("scrapeFeeds still works when a feed fails before any status was stored", async () => {
  const { status } = await scrapeFeeds(makeScrapers(["ice-pack"]), {
    ...previous,
    loadStatus: async () => { throw new Error("404"); },
  }, NOW);
  assert.deepEqual(status["ice-pack"], { ok: false, lastAttempt: NOW, lastSuccess: null });
});

test("scrapeFeeds fails rather than dropping a feed's games when the old ones can't be loaded", async () => {
  await assert.rejects(scrapeFeeds(makeScrapers(["ice-pack"]), {
    ...previous,
    loadGames: async () => { throw new Error("S3 is down"); },
  }, NOW), /S3 is down/);
});
