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

export async function scrapeStickAndPuckCairns(): Promise<Game[]> {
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

export async function scrapeStickAndPuckEssex(): Promise<Game[]> {
  const events = await fetchEssexSchedule("Stick");
  return events
    .filter(event => STICK_AND_PUCK_PATTERN.test(event.name ?? ""))
    .map(event => makeSession("Essex", event.start, event.end, `stickandpuck-essex-${event.id}`));
}

export async function scrapeStickAndPuckLeddy(): Promise<Game[]> {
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  for (const scrape of [scrapeStickAndPuckCairns, scrapeStickAndPuckEssex, scrapeStickAndPuckLeddy]) {
    scrape().then(sessions => console.log(sessions)).catch(console.error);
  }
}
