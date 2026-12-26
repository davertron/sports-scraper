// Fetchers for the public schedules of the local rinks, shared by the
// scrapers that pick different events out of the same schedule.
import type { CairnsGame } from "../types.ts";
import { fetchWithRetry } from "./fetchWithRetry.ts";

export type EssexEvent = {
  id: string;
  start: string;
  end: string;
  name?: string;
};

export async function fetchCairnsSchedule(): Promise<CairnsGame[]> {
  const response = await fetchWithRetry("https://cairnsarena.finnlyconnect.com/schedule/460");
  const html = await response.text();

  // Extract the JSON data from the script tag
  const match = html.match(/_onlineScheduleList\s*=\s*(\[.*?\]);/s);
  if (!match) {
    throw new Error(`No schedule data found on the Cairns schedule page (status ${response.status})`);
  }
  return JSON.parse(match[1]);
}

export async function fetchEssexSchedule(searchTerm: string): Promise<EssexEvent[]> {
  // GOTCHA (see README "Known Gotchas"): this used to be a hardcoded
  // start/end date range for "this season", which silently went stale once
  // the season it named ended -- Essex games stopped showing up anywhere
  // (site or calendar) with no error, while Cairns kept working since its
  // scrape isn't date-bounded. Fixed by computing the window below instead
  // of hardcoding it, so it should no longer need a yearly manual bump --
  // but if Essex games ever go missing again, check this first.
  //
  // Query the full current hockey season (Sept-April) rather than a fixed
  // date range, so this doesn't need manual updates every year. The window
  // is anchored to the season's *start*, not to "today", because the result
  // of this fetch entirely replaces the stored Essex data each run (see
  // scrapeFeeds.ts) -- a window that rolls forward relative to today
  // would drop early-season games (and their scores) once they age out of
  // it, even though the season isn't over yet.
  const today = Temporal.Now.plainDateISO("America/New_York");
  // Season flips from "last" to "next" in July, ahead of the September
  // start, since rinks often publish the upcoming season's schedule in
  // August.
  const seasonStartYear = today.month >= 7 ? today.year : today.year - 1;
  const seasonStart = Temporal.PlainDate.from({ year: seasonStartYear, month: 9, day: 1 });
  const seasonEnd = Temporal.PlainDate.from({ year: seasonStartYear + 1, month: 4, day: 1 });
  const params = {
    SiteIds: "12",
    SpaceIds: "0",
    ClassIds: "0",
    GroupIds: "0",
    TypeIds: "0",
    Status: "",
    EventTypeIds: "0",
    FieldIds: "0",
    start: seasonStart.toString(),
    end: seasonEnd.toString(),
    IsPublic: "1",
    IsRequestCalendar: "false",
    ApprovedOnly: "1",
    ShowDetailsOnly: "1",
    ShowDetailsLink: "1",
    ShowSetupBreakdown: "0",
    HideAlwaysAvailable: "false",
    ShowAllBlockedDates: "false",
    GroupForAllowDoubleBooking: "0",
    SearchTerm: searchTerm,
    FilterOption: "1",
    CalendarInformationFilterOption: "0",
    EventDuration: "0",
    _: Date.now().toString(),
  };

  const baseUrl = "https://vt3.mlschedules.com/Service/SMSwcf.svc/GetEventsFormattedMultiSelect";
  const response = await fetchWithRetry(`${baseUrl}?${new URLSearchParams(params)}`, {
    method: "GET",
    headers: {
      "Accept": "application/json",
      "Content-Type": "application/json",
    },
  });

  const events = await response.json();
  if (!Array.isArray(events)) {
    throw new Error(`Essex schedule did not return a list of events (status ${response.status})`);
  }
  return events;
}
