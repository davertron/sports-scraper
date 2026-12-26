import type { Game } from "../types.ts";
import { FEEDS, gamesFromFeed } from "./feeds.ts";
import type { FeedId, ScrapeStatus } from "./feeds.ts";

export type Scrapers = Record<FeedId, () => Promise<Game[]>>;

export type PreviousData = {
  loadGames: () => Promise<Game[]>;
  loadStatus: () => Promise<ScrapeStatus>;
};

export type ScrapeResult = {
  games: Game[];
  status: ScrapeStatus;
  failed: FeedId[];
};

// Scrapes every feed independently. A feed that fails keeps the games (and the
// last-scraped time) from the previous run, so one site being down doesn't
// hold up the others.
export async function scrapeFeeds(
  scrapers: Scrapers,
  previous: PreviousData,
  now = Date.now(),
): Promise<ScrapeResult> {
  const results = await Promise.allSettled(FEEDS.map(async feed => scrapers[feed.id]()));

  const failed = FEEDS.filter((_, i) => results[i].status === "rejected").map(feed => feed.id);
  let previousGames: Game[] = [];
  let previousStatus: ScrapeStatus = {};
  if (failed.length > 0) {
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
  FEEDS.forEach((feed, i) => {
    const result = results[i];
    if (result.status === "fulfilled") {
      console.log(`${feed.id}: scraped ${result.value.length} games`);
      games.push(...result.value);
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

  return { games, status, failed };
}
