import type { Game } from "../types.ts";

// Every schedule we scrape, in the order they're listed at the bottom of the
// sports page. Kept free of scraping code so the site build can use it too.
export type Feed = {
  id: string;
  team: string;
  source: string;
  // The page a person would look at to double check us, which isn't always
  // the URL we scrape.
  url: string;
  // Every game from this feed has a sourceId starting with this. It's how we
  // find a feed's games in previously stored data.
  sourceIdPrefix: string;
  // Set to true to stop scraping this feed, e.g. in the off-season. Its
  // already stored games stay on the schedule, and the page marks it paused.
  paused?: boolean;
};

const CAIRNS_URL = "https://cairnsarena.finnlyconnect.com/schedule/460";
// Essex's schedule comes from an API with no public page that we know of, so
// this is the rink's own page.
const ESSEX_URL = "https://www.ewsd.org/page/skating-facility";

export const FEEDS = [
  {
    id: "ice-pack",
    team: "Ice Pack",
    source: "Full Stride",
    url: "https://fullstridestaging.com/schedule_nf.php?league=1&programme_abbr=SDU",
    sourceIdPrefix: "icepack-",
    paused: true, // Not currently playing
  },
  {
    id: "druckerman-cairns",
    team: "Druckerman",
    source: "Cairns",
    url: CAIRNS_URL,
    sourceIdPrefix: "cairns-",
    paused: true, // Usually spring/summer only
  },
  { id: "druckerman-essex", team: "Druckerman", source: "Essex", url: ESSEX_URL, sourceIdPrefix: "essex-" },
  {
    id: "big-fat-nerds",
    team: "Big Fat Nerds",
    source: "Social Sports VT",
    url: "https://www.socialsportsvt.com/summer-coed-schedule--results--and-standings#Schedule",
    sourceIdPrefix: "bigfatnerds-",
    paused: true, // Spring/summer only
  },
  { id: "stick-and-puck-cairns", team: "Stick and Puck", source: "Cairns", url: CAIRNS_URL, sourceIdPrefix: "stickandpuck-cairns-" },
  { id: "stick-and-puck-essex", team: "Stick and Puck", source: "Essex", url: ESSEX_URL, sourceIdPrefix: "stickandpuck-essex-" },
  {
    id: "stick-and-puck-leddy",
    team: "Stick and Puck",
    source: "Leddy",
    url: "https://burlingtonvt.gov/calendar.aspx?CID=29",
    sourceIdPrefix: "stickandpuck-leddy-",
  },
] as const satisfies readonly Feed[];

export type FeedId = (typeof FEEDS)[number]["id"];

// FEEDS as plain feeds, for code that doesn't care about the exact values.
export type KnownFeed = Feed & { id: FeedId };

export type FeedStatus = {
  // Whether the most recent scrape of this feed worked.
  ok: boolean;
  lastAttempt: number;
  // null if it hasn't succeeded since we started keeping track.
  lastSuccess: number | null;
};

// Stored next to the games as hockey-games/status.json.
export type ScrapeStatus = Partial<Record<FeedId, FeedStatus>>;

export function gamesFromFeed(games: Game[], feed: Feed): Game[] {
  return games.filter(game => game.sourceId.startsWith(feed.sourceIdPrefix));
}
