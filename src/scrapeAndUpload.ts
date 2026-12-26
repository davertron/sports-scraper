import { fileURLToPath } from "node:url";
import type { Game } from "./types.ts";
import { FEEDS } from "./utils/feeds.ts";
import type { ScrapeStatus } from "./utils/feeds.ts";
import { scrapeFeeds } from "./utils/scrapeFeeds.ts";
import type { Scrapers } from "./utils/scrapeFeeds.ts";
import { scrapeDruckermanCairns, scrapeDruckermanEssex } from "./utils/scrapeDruckermanGames.ts";
import { scrapeIcePackGames } from "./utils/scrapeIcePackGames.ts";
import {
  scrapeStickAndPuckCairns,
  scrapeStickAndPuckEssex,
  scrapeStickAndPuckLeddy,
} from "./utils/scrapeStickAndPuck.ts";
import { getFromS3, uploadJsonToS3, uploadToS3 } from "./utils/s3.ts";
import { scrapeBigFatNerdsGames } from "./utils/scrapeBigFatNerdsGames.ts";

const STATUS_KEY = "hockey-games/status.json";

const scrapers: Scrapers = {
  "ice-pack": scrapeIcePackGames,
  "druckerman-cairns": scrapeDruckermanCairns,
  "druckerman-essex": scrapeDruckermanEssex,
  "big-fat-nerds": scrapeBigFatNerdsGames,
  "stick-and-puck-cairns": scrapeStickAndPuckCairns,
  "stick-and-puck-essex": scrapeStickAndPuckEssex,
  "stick-and-puck-leddy": scrapeStickAndPuckLeddy,
};

async function main() {
  try {
    console.log("Starting hockey data scrape...");
    const { games, status, failed } = await scrapeFeeds(scrapers, {
      loadGames: async () => await getFromS3("hockey-games/latest.json") as Game[],
      loadStatus: async () => await getFromS3(STATUS_KEY) as ScrapeStatus,
    });
    console.log(`Have ${games.length} games in total`);

    console.log("Games:", games);

    const dataString = JSON.stringify(games);
    const messageBuffer = new TextEncoder().encode(dataString);
    const hashBuffer = await crypto.subtle.digest("SHA-256", messageBuffer);
    const hash = Buffer.from(hashBuffer).toString("hex");
    console.log(`Calculated hash: ${hash}`);
    // TODO: Might be good to put this somewhere else since they aren't all
    // hockey games...
    const key = `hockey-games/${hash}.json`;
    
    const uploaded = await uploadToS3(games, key);
    if (uploaded) {
      console.log("Successfully uploaded new data to S3");
    } else {
      console.log("Data already stored, only refreshed latest.json");
    }

    // After the games, so the page never claims to be fresher than its data.
    await uploadJsonToS3(status, STATUS_KEY);

    for (const id of failed) {
      // Shows up as an annotation on the GitHub Actions run.
      console.log(`::warning::Could not scrape ${id}, kept its last good data`);
    }
    if (failed.length === FEEDS.length) {
      throw new Error("Every feed failed to scrape");
    }
  } catch (error) {
    console.error("Error in scrape and upload process:", error);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}
