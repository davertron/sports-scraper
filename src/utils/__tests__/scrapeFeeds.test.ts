import { test } from "node:test";
import assert from "node:assert/strict";
import type { Game } from "../../types.ts";
import { FEEDS } from "../feeds.ts";
import type { FeedId, KnownFeed, ScrapeStatus } from "../feeds.ts";
import { scrapeFeeds } from "../scrapeFeeds.ts";
import type { Scrapers } from "../scrapeFeeds.ts";

// Which feeds are paused changes with the seasons, so the tests don't use it.
const ACTIVE: KnownFeed[] = FEEDS.map(feed => ({ ...feed, paused: false }));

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
  const { games, status, failed } = await scrapeFeeds(makeScrapers(), { loadGames: unavailable, loadStatus: unavailable }, NOW, ACTIVE);

  assert.deepEqual(games.map(g => g.sourceId), FEEDS.map(f => `${f.sourceIdPrefix}new`));
  assert.deepEqual(failed, []);
  for (const feed of FEEDS) {
    assert.deepEqual(status[feed.id], { ok: true, lastAttempt: NOW, lastSuccess: NOW });
  }
});

test("scrapeFeeds keeps a failed feed's own old games and last-scraped time, and updates the rest", async () => {
  const { games, status, failed } = await scrapeFeeds(makeScrapers(["druckerman-cairns"]), previous, NOW, ACTIVE);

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
  }, NOW, ACTIVE);
  assert.deepEqual(status["ice-pack"], { ok: false, lastAttempt: NOW, lastSuccess: null });
});

test("scrapeFeeds fails rather than dropping a feed's games when the old ones can't be loaded", async () => {
  await assert.rejects(scrapeFeeds(makeScrapers(["ice-pack"]), {
    ...previous,
    loadGames: async () => { throw new Error("S3 is down"); },
  }, NOW, ACTIVE), /S3 is down/);
});

test("scrapeFeeds doesn't scrape a paused feed, but keeps its games and last-scraped time", async () => {
  const feeds = ACTIVE.map(feed => ({ ...feed, paused: feed.id === "druckerman-cairns" }));
  // It would fail if it was scraped
  const { games, status, failed } = await scrapeFeeds(makeScrapers(["druckerman-cairns"]), previous, NOW, feeds);

  assert.deepEqual(
    games.map(g => g.sourceId),
    FEEDS.map(f => `${f.sourceIdPrefix}${f.id === "druckerman-cairns" ? "old" : "new"}`),
  );
  assert.deepEqual(failed, []);
  assert.deepEqual(status["druckerman-cairns"], { ok: true, lastAttempt: YESTERDAY, lastSuccess: YESTERDAY });
});

test("scrapeFeeds reports allFailed when every feed that isn't paused fails", async () => {
  const feeds = ACTIVE.map(feed => ({ ...feed, paused: feed.id === "ice-pack" }));
  const all = FEEDS.map(feed => feed.id);
  assert.equal((await scrapeFeeds(makeScrapers(all), previous, NOW, feeds)).allFailed, true);
  assert.equal((await scrapeFeeds(makeScrapers(["druckerman-essex"]), previous, NOW, feeds)).allFailed, false);
});
