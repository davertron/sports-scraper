import { fileURLToPath } from "node:url";
import type { Game } from "../types.ts";
import { STICK_AND_PUCK } from "../types.ts";
import { fetchWithRetry } from "./fetchWithRetry.ts";
import { toUTCMillis } from "./formatters.ts";
import { fetchCairnsSchedule, fetchEssexSchedule } from "./rinkSchedules.ts";

// iCal feed of the City of Burlington's "Recreation Drop-in Programs"
// calendar (https://burlingtonvt.gov/calendar.aspx?CID=29), which is where
// Leddy Park's arena sessions are published.
const LEDDY_ICAL_URL = "https://burlingtonvt.gov/common/modules/iCalendar/iCalendar.aspx?catID=29&feed=calendar";

// Rinks write it as "Stick & Puck", "Stick and Puck", "Stick n Puck"...
const STICK_AND_PUCK_PATTERN = /stick\s*(?:&|and|n|'n')\s*puck/i;

function makeSession(rink: string, start: string, end: string, sourceId: string): Game {
  return {
    rink,
    eventStartTime: toUTCMillis(start),
    eventEndTime: toUTCMillis(end),
    sourceId,
    opponent: "",
    score: "",
    team: STICK_AND_PUCK,
  };
}

async function scrapeCairns(): Promise<Game[]> {
  const events = await fetchCairnsSchedule();
  return events
    .filter(event => STICK_AND_PUCK_PATTERN.test(`${event.EventTypeName ?? ""} | ${event.AccountName}`))
    .map(event => makeSession(
      event.FacilityName.replace("Rink", "Cairns"),
      event.EventStartTime,
      event.EventEndTime,
      `stickandpuck-cairns-${event.EventId}`,
    ));
}

async function scrapeEssex(): Promise<Game[]> {
  const events = await fetchEssexSchedule("Stick");
  return events
    .filter(event => STICK_AND_PUCK_PATTERN.test(event.name ?? ""))
    .map(event => makeSession("Essex", event.start, event.end, `stickandpuck-essex-${event.id}`));
}

async function scrapeLeddy(): Promise<Game[]> {
  const response = await fetchWithRetry(LEDDY_ICAL_URL);
  const text = await response.text();
  if (!response.ok || !text.includes("BEGIN:VCALENDAR")) {
    throw new Error(`Leddy calendar feed did not return a calendar (status ${response.status})`);
  }

  // Long iCal lines are folded: a line break followed by whitespace.
  const unfolded = text.replace(/\r?\n[ \t]/g, "");
  const sessions: Game[] = [];
  for (const block of unfolded.split("BEGIN:VEVENT").slice(1)) {
    // Matches both "SUMMARY:x" and "DTSTART;TZID=America/New_York:x"
    const field = (name: string) =>
      block.match(new RegExp(`^${name}(?:;[^:\\r\\n]*)?:(.*)$`, "m"))?.[1].trim() ?? "";

    if (!STICK_AND_PUCK_PATTERN.test(field("SUMMARY")) || !/leddy/i.test(field("LOCATION"))) {
      continue;
    }
    const start = field("DTSTART");
    const end = field("DTEND");
    // The feed publishes local (America/New_York) date-times.
    if (!/^\d{8}T\d{6}$/.test(start) || !/^\d{8}T\d{6}$/.test(end)) {
      console.warn(`Skipping Leddy session with unexpected times: ${start} - ${end}`);
      continue;
    }
    sessions.push(makeSession("Leddy", start, end, `stickandpuck-leddy-${field("UID")}`));
  }
  return sessions;
}

// These sessions are a nice-to-have next to the actual games, so one rink's
// site being down is logged and skipped rather than failing the whole scrape.
export async function scrapeStickAndPuck(): Promise<Game[]> {
  const rinks = { Cairns: scrapeCairns, Essex: scrapeEssex, Leddy: scrapeLeddy };
  const sessions = await Promise.all(
    Object.entries(rinks).map(async ([rink, scrape]) => {
      try {
        const found = await scrape();
        console.log(`Found ${found.length} stick and puck sessions at ${rink}`);
        return found;
      } catch (error) {
        console.error(`Failed to scrape stick and puck sessions at ${rink}:`, error);
        return [];
      }
    }),
  );
  return sessions.flat().sort((a, b) => a.eventStartTime - b.eventStartTime);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  scrapeStickAndPuck().then(sessions => console.log(sessions)).catch(console.error);
}
