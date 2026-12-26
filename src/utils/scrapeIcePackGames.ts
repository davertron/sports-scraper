import * as cheerio from "cheerio";
import type { Game } from "../types.ts";
import { monthNameToNumber, to24Hour, zonedMillis } from "./formatters.ts";
import { fetchWithRetry } from "./fetchWithRetry.ts";

const FULL_STRIDE_URL = "https://fullstridestaging.com/schedule_nf.php?league=1&programme_abbr=SDU";

// The dates look like this: Jan 14 (Tue)9:50 pm
// Cancelled games have "CANCELLED" jammed into the same cell, e.g.
// "Jul 20 (Mon)9:50 pmCANCELLED" -- strip it out and surface it separately
// rather than letting it break date parsing.
const CANCELLED_PATTERN = /cancelled/i;
const DATE_PATTERN = /^([A-Za-z]{3})\s+(\d{1,2})\s+(\d{1,2}):(\d{2})\s*([ap]m)$/i;

const WEEKDAYS = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

// The page doesn't say which year a game is in, and a season can span New
// Year's. The same date never falls on the same weekday in neighboring years,
// so the weekday on the page tells us which one it is.
function yearOf(month: number, day: number, weekday: string): number {
  const thisYear = Temporal.Now.plainDateISO("America/New_York").year;
  const dayOfWeek = WEEKDAYS.indexOf(weekday.toLowerCase()) + 1;
  const year = [thisYear, thisYear + 1, thisYear - 1].find(
    year => Temporal.PlainDate.from({ year, month, day }).dayOfWeek === dayOfWeek,
  );
  return year ?? thisYear;
}

function parseDate(dateString: string): { startTime: number; cancelled: boolean } {
  const cancelled = CANCELLED_PATTERN.test(dateString);
  // Strip out the day of week part (i.e. Mon) and any cancellation marker to simplify parsing
  const weekday = dateString.match(/\(([^)]+)\)/)?.[1] ?? "";
  const cleaned = dateString.replace(/\s*\([^)]+\)/, " ").replace(CANCELLED_PATTERN, "").trim();
  const match = cleaned.match(DATE_PATTERN);
  if (!match) {
    throw new Error(`Unable to parse Ice Pack game date: "${cleaned}"`);
  }
  const [, monthName, day, hour12, minute, meridiem] = match;
  const month = monthNameToNumber(monthName);

  const startTime = zonedMillis({
    year: yearOf(month, Number(day), weekday),
    month,
    day: Number(day),
    hour: to24Hour(Number(hour12), meridiem),
    minute: Number(minute),
  });

  return { startTime, cancelled };
}

export async function scrapeIcePackGames(): Promise<Game[]> {
  const response = await fetchWithRetry(FULL_STRIDE_URL);
  if (!response.ok) {
    throw new Error(`Ice Pack schedule page returned status ${response.status}`);
  }
  const html = await response.text();

  const allGames: Game[] = [];

  const $ = cheerio.load(html);

  const $scheduleRows = $(
    "body > font > table > tbody > tr:nth-child(4) > td > table > tbody > tr",
  );

  // Between seasons the site serves the same page with empty tables, and with
  // broken markup that the selector above doesn't match. That's really "no
  // games", but anything else without a schedule table isn't.
  const isEmptySchedulePage = html.includes("League Standings & Schedules") && !html.includes("Ice Pack");
  if ($scheduleRows.length === 0 && !isEmptySchedulePage) {
    throw new Error("No schedule table found on the Ice Pack schedule page");
  }

  $scheduleRows.each((index: number, row) => {
    if (index !== 0) {
      const tds = $(row).find("td");
      const firstTeam = $(tds[3]).find("tr:nth-child(1) td:nth-child(1) font").text();
      const secondTeam = $(tds[3]).find("tr:nth-child(2) td:nth-child(1) font").text();
      const isIcePackGame = firstTeam === "Ice Pack" || secondTeam === "Ice Pack";
      if (!isIcePackGame) {
        return;
      }
      const firstScore = $(tds[3]).find("tr:nth-child(1) td:nth-child(2) font").text().trim();
      const secondScore = $(tds[3]).find("tr:nth-child(2) td:nth-child(2) font").text().trim();
      const grossStartTime = $(tds[0]).text();
      const { startTime, cancelled } = parseDate(grossStartTime);
      const endTime = startTime + 60 * 60 * 1000; // Just add an hour to startTime
      const opponent = firstTeam === "Ice Pack" ? secondTeam : firstTeam;
      // Always put Ice Pack score first
      const score = firstTeam === "Ice Pack" ? `${firstScore} - ${secondScore}` : `${secondScore} - ${firstScore}`;
      const gameNum = $(tds[2]).text();
      //  (rink, team, start_time, end_time, opponent, score, source_id)
      const game = {
        eventStartTime: startTime,
        eventEndTime: endTime,
        rink: $(tds[1]).text().replace(/Cairns - (\d)/, "Cairns $1"),
        opponent,
        score,
        team: "Ice Pack",
        sourceId: `icepack-${gameNum}`,
        cancelled,
      };
      allGames.push(game);
    }
  });

  return allGames;
}