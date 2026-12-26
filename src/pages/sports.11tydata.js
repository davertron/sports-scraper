// formatters.ts/overrideGames.ts use `import type` (needed for Node's own
// type-stripping, see formatters.ts), which Eleventy's --serve/--watch
// dependency walker can't parse (it uses a plain-JS parser, not TS-aware).
// A *static* import of those files here trips that walker and crashes the
// dev server (build is unaffected -- this only matters for --serve/--watch).
// Dynamic import() sidesteps it: the walker only follows static import
// declarations, so it never has a reason to open those files.
const { formatGameTime, formatTime } = await import("../utils/formatters.ts");
const { overrideGames } = await import("../utils/overrideGames.ts");
const { FEEDS, gamesFromFeed } = await import("../utils/feeds.ts");
const { fetchWithRetry } = await import("../utils/fetchWithRetry.ts");

// 'M/d (EEE)' style label, e.g. "5/7 (Wed)" -- matches the old date-fns-tz
// formatInTimeZone(ts, 'America/New_York', 'M/d (EEE)') output.
function formatDayLabel(timestampMs) {
  const date = new Date(timestampMs);
  const month = date.toLocaleString("en-US", { month: "numeric", timeZone: "America/New_York" });
  const day = date.toLocaleString("en-US", { day: "numeric", timeZone: "America/New_York" });
  const weekday = date.toLocaleString("en-US", { weekday: "short", timeZone: "America/New_York" });
  return `${month}/${day} (${weekday})`;
}

function gameDate(timestampMs) {
  return Temporal.Instant.fromEpochMilliseconds(timestampMs)
    .toZonedDateTimeISO("America/New_York")
    .toPlainDate();
}

// CSS class-safe team slug, e.g. "Big Fat Nerds" -> "big-fat-nerds". Computed
// here rather than in the template so the template only does property access.
function teamClass(team) {
  return team.replace(/\s+/g, "-").toLowerCase();
}

function convertToTableRow(game) {
  if (!game.eventStartTime || !game.eventEndTime) {
    console.debug(`Game is missing eventStartTime or eventEndTime: `, game);
    return null;
  }

  const teamDisplay = game.team === "Ice Pack" ? `${game.team} vs. ${game.opponent}` : game.team;

  return {
    isPastGame: game.eventStartTime < Date.now(),
    teamDisplay,
    team: game.team,
    teamClass: teamClass(game.team),
    gameTime: formatGameTime(game),
    day: formatDayLabel(game.eventStartTime),
    time: formatTime(new Date(game.eventStartTime)),
    rink: game.rink,
    score: game.score || "-",
    cancelled: game.cancelled || false,
  };
}

// e.g. "Dec 26, 12:05 AM"
function formatDateTime(timestampMs) {
  return new Date(timestampMs).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/New_York",
  });
}

async function fetchScrapeStatus() {
  try {
    const response = await fetchWithRetry("https://d1msdfi79mlr9u.cloudfront.net/hockey-games/status.json");
    if (response.ok) {
      return await response.json();
    }
    console.warn(`No scrape status available (status ${response.status})`);
  } catch (error) {
    console.warn("Failed to fetch scrape status:", error);
  }
  // Only the "last scraped" times are missing then, so still build the page.
  return {};
}

function convertToFeedRow(feed, games, status) {
  const lastSuccess = status?.lastSuccess;
  return {
    team: feed.team,
    teamClass: teamClass(feed.team),
    source: feed.source,
    url: feed.url,
    upcoming: gamesFromFeed(games, feed).filter((game) => game.eventStartTime >= Date.now()).length,
    lastScraped: lastSuccess ? formatDateTime(lastSuccess) : "",
    lastScrapedISO: lastSuccess ? new Date(lastSuccess).toISOString() : "",
    paused: feed.paused ?? false,
    failedAt: status && !status.ok && !feed.paused ? formatDateTime(status.lastAttempt) : "",
  };
}

export default async function () {
  const response = await fetchWithRetry("https://d1msdfi79mlr9u.cloudfront.net/hockey-games/latest.json");
  const games = overrideGames(await response.json());

  // Let's generate a calendar view for this week and the following two weeks.
  // Each week starts on Sunday and ends on Saturday.
  const today = Temporal.Now.plainDateISO("America/New_York");
  // Temporal's dayOfWeek is 1 (Monday) - 7 (Sunday); walk back to the most
  // recent Sunday (0 days back if today already is Sunday).
  const daysSinceSunday = today.dayOfWeek === 7 ? 0 : today.dayOfWeek;
  const startOfWeekDate = today.subtract({ days: daysSinceSunday });

  const nextThreeWeeks = [];
  let currentWeek = [];

  for (let i = 0; i < 21; i++) { // 3 weeks * 7 days = 21
    const currentDay = startOfWeekDate.add({ days: i });
    currentWeek.push({
      dayOfMonth: currentDay.toLocaleString("en-US", { day: "numeric" }),
      isToday: currentDay.equals(today),
      isPast: Temporal.PlainDate.compare(currentDay, today) < 0,
      games: games
        .filter((game) => gameDate(game.eventStartTime).equals(currentDay))
        .sort((a, b) => a.eventStartTime - b.eventStartTime)
        .map((game) => ({
          ...game,
          teamClass: teamClass(game.team),
          // Which rink matters most for stick and puck, and there can be
          // several a day, so show it rather than hiding it in the tooltip.
          label: game.team === "Stick and Puck" ? `${game.rink} S&P` : game.team,
          time: formatTime(new Date(game.eventStartTime)),
        })),
    });
    if (currentWeek.length === 7) {
      nextThreeWeeks.push(currentWeek);
      currentWeek = [];
    }
  }

  const tableRows = games
    .sort((a, b) => a.eventStartTime - b.eventStartTime)
    .map(convertToTableRow)
    .filter(Boolean);

  const teams = [...new Set(games.map((game) => game.team))];

  const scrapeStatus = await fetchScrapeStatus();
  const feeds = FEEDS.map((feed) => convertToFeedRow(feed, games, scrapeStatus[feed.id]));

  return { nextThreeWeeks, tableRows, teams, feeds };
}
