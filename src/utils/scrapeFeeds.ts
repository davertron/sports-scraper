import type { Game } from "../types.ts";
import { FEEDS, gamesFromFeed } from "./feeds.ts";
import type { FeedId, KnownFeed, ScrapeStatus } from "./feeds.ts";

export type Scrapers = Record<FeedId, () => Promise<Game[]>>;

export type PreviousData = {
  loadGames: () => Promise<Game[]>;
  loadStatus: () => Promise<ScrapeStatus>;
};

export type ScrapeResult = {
  games: Game[];
  status: ScrapeStatus;
  failed: FeedId[];
  // True when there was something to scrape and none of it worked.
  allFailed: boolean;
};

// Scrapes every feed independently. A feed that fails keeps the games (and the
// last-scraped time) from the previous run, so one site being down doesn't
// hold up the others. A paused feed isn't scraped at all and keeps its games too.
export async function scrapeFeeds(
  scrapers: Scrapers,
  previous: PreviousData,
  now = Date.now(),
  feeds: readonly KnownFeed[] = FEEDS,
): Promise<ScrapeResult> {
  const results = await Promise.allSettled(
    feeds.map(async feed => feed.paused ? null : scrapers[feed.id]()),
  );

  const failed = feeds.filter((_, i) => results[i].status === "rejected").map(feed => feed.id);
  let previousGames: Game[] = [];
  let previousStatus: ScrapeStatus = {};
  if (failed.length > 0 || feeds.some(feed => feed.paused)) {
    // Deliberately not caught: without the old games we'd have to publish a
    // schedule with this feed's games missing, which is worse than no update.
    previousGames = await previous.loadGames();
    try {
      previousStatus = await previous.loadStatus();
    } catch (error) {
      // Expected until the first status file has been written.
      console.warn("No previous scrape status available:", error);
    }
  }

  const games: Game[] = [];
  const status: ScrapeStatus = {};
  feeds.forEach((feed, i) => {
    const result = results[i];
    if (feed.paused) {
      const kept = gamesFromFeed(previousGames, feed);
      console.log(`${feed.id}: paused, keeping ${kept.length} stored games`);
      games.push(...kept);
      const lastStatus = previousStatus[feed.id];
      if (lastStatus) {
        status[feed.id] = lastStatus;
      }
    } else if (result.status === "fulfilled") {
      console.log(`${feed.id}: scraped ${result.value!.length} games`);
      games.push(...result.value!);
      status[feed.id] = { ok: true, lastAttempt: now, lastSuccess: now };
    } else {
      const kept = gamesFromFeed(previousGames, feed);
      console.error(`${feed.id}: scrape failed, keeping ${kept.length} games from the last good scrape:`, result.reason);
      games.push(...kept);
      status[feed.id] = {
        ok: false,
        lastAttempt: now,
        lastSuccess: previousStatus[feed.id]?.lastSuccess ?? null,
      };
    }
  });

  const active = feeds.filter(feed => !feed.paused);
  return { games, status, failed, allFailed: active.length > 0 && failed.length === active.length };
}
