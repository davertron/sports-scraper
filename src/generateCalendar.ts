import { fileURLToPath } from "node:url";
import type { Game } from "./types.ts";
import { STICK_AND_PUCK } from "./types.ts";
import { uploadCalendarToS3 } from "./utils/s3.ts";
import { fetchWithRetry } from "./utils/fetchWithRetry.ts";

export function generateICS(calendarName: string, games: Game[]): string {
  const now = new Date();
  const calendar = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Hockey Schedule//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${calendarName}`,
    "X-WR-TIMEZONE:America/New_York",
  ];

  for (const game of games) {
    if (!game.eventStartTime || !game.eventEndTime) {
      console.debug(`Game is missing eventStartTime or eventEndTime, not generating calendar entry for: `, game);
      continue;
    }

    const startDate = new Date(game.eventStartTime);
    const endDate = new Date(game.eventEndTime);
    
    // Format dates in ICS format
    const formatDate = (date: Date) => {
      return date.toISOString()
        .replace(/[-:]/g, "")
        .replace(/\.\d{3}/, "");
    };

    // Customize summary based on team type
    let summary;
    let description = game.score ? `Score: ${game.score}` : '';
    switch(game.team) {
      case "Ice Pack":
        summary = `🏒 ${game.rink} - ${game.team} vs ${game.opponent || 'TBD'}`;
        break;
      case "Druckerman":
        summary = `🏒 ${game.rink} - ${game.team} Skate`;
        break;
      case STICK_AND_PUCK:
        summary = `🏒 ${game.rink} - ${game.team}`;
        break;
      case "Big Fat Nerds":
      default:
        summary = `⚽ ${game.rink} - ${game.team} vs ${game.opponent || 'TBD'}`;
        description += `\\n\\nTree Farm Map: https://s3.us-east-1.amazonaws.com/files.davertron.com/treefarm_map.jpg`;
        break;
    }

    const event = [
      "BEGIN:VEVENT",
      `DTSTAMP:${formatDate(now)}`,
      `DTSTART:${formatDate(startDate)}`,
      `DTEND:${formatDate(endDate)}`,
      `SUMMARY:${summary}`,
      description ? `DESCRIPTION:${description}` : "DESCRIPTION:",
      "END:VEVENT",
    ];

    calendar.push(...event);
  }

  calendar.push("END:VCALENDAR");
  return calendar.join("\r\n");
}

async function main() {
  try {
    console.log("Fetching hockey games data...");
    const response = await fetchWithRetry("https://d1msdfi79mlr9u.cloudfront.net/hockey-games/latest.json");
    const games = await response.json() as Game[];
    
    console.log(`Generating calendar for ${games.length} games...`);
    const icsContent = generateICS("Hockey Schedule", games);
    
    // Use a stable filename for the calendar
    const key = "hockey-calendar/schedule.ics";
    
    console.log("Uploading calendar to S3...");
    const uploaded = await uploadCalendarToS3(icsContent, key);
    
    if (uploaded) {
      console.log("Successfully uploaded new calendar to S3");
    } else {
      console.log("Calendar unchanged, no upload needed");
    }

    // Split the games into separate calendars for each team
    const icePackGames = games.filter(game => game.team === "Ice Pack");
    const druckermanGames = games.filter(game => game.team === "Druckerman");
    const bigFatNerdsGames = games.filter(game => game.team === "Big Fat Nerds");

    const stickAndPuckSessions = games.filter(game => game.team === STICK_AND_PUCK);

    const icePackCalendar = generateICS("Ice Pack Schedule", icePackGames);
    const druckermanCalendar = generateICS("Druckerman Schedule", druckermanGames);
    const bigFatNerdsCalendar = generateICS("Big Fat Nerds Schedule", bigFatNerdsGames);
    const stickAndPuckCalendar = generateICS("Stick and Puck Schedule", stickAndPuckSessions);

    const icePackKey = "hockey-calendar/ice-pack-schedule.ics";
    const druckermanKey = "hockey-calendar/druckerman-schedule.ics";
    const bigFatNerdsKey = "hockey-calendar/big-fat-nerds-schedule.ics";
    const stickAndPuckKey = "hockey-calendar/stick-and-puck-schedule.ics";

    const icePackUploaded = await uploadCalendarToS3(icePackCalendar, icePackKey);
    const druckermanUploaded = await uploadCalendarToS3(druckermanCalendar, druckermanKey); 
    const bigFatNerdsUploaded = await uploadCalendarToS3(bigFatNerdsCalendar, bigFatNerdsKey);
    const stickAndPuckUploaded = await uploadCalendarToS3(stickAndPuckCalendar, stickAndPuckKey);

    if (icePackUploaded) {
      console.log("Successfully uploaded new ice pack calendar to S3");
    } else {
      console.log("Ice pack calendar unchanged, no upload needed");
    }
    
    if (druckermanUploaded) {
      console.log("Successfully uploaded new druckerman calendar to S3");
    } else {
      console.log("Druckerman calendar unchanged, no upload needed");
    }

    if (bigFatNerdsUploaded) {
      console.log("Successfully uploaded new big fat nerds calendar to S3");
    } else {
      console.log("Big fat nerds calendar unchanged, no upload needed");
    }

    if (stickAndPuckUploaded) {
      console.log("Successfully uploaded new stick and puck calendar to S3");
    } else {
      console.log("Stick and puck calendar unchanged, no upload needed");
    }
  } catch (error) {
    console.error("Error in calendar generation process:", error);
    process.exit(1);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main();
}