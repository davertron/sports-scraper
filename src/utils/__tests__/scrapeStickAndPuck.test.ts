import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { scrapeStickAndPuckCairns, scrapeStickAndPuckEssex, scrapeStickAndPuckLeddy } from "../scrapeStickAndPuck.ts";

const cairnsHtml = `<script>
var _onlineScheduleList = [
  {"AccountName":"Stick & Puck","EventTypeName":"Stick and Puck","EventStartTime":"2026-12-23T16:00:00","EventEndTime":"2026-12-23T17:00:00","FacilityName":"Rink 1","EventId":6716068},
  {"AccountName":"Druckerman","EventTypeName":"Adult Hockey","EventStartTime":"2026-12-23T06:40:00","EventEndTime":"2026-12-23T07:40:00","FacilityName":"Rink 2","EventId":1}
];
</script>`;

const essexEvents = [
  { id: "105790", name: "Stick and Puck", start: "2026-12-24T11:15:00", end: "2026-12-24T12:45:00" },
  { id: "2", name: "Chopsticks Club", start: "2026-12-24T13:00:00", end: "2026-12-24T14:00:00" },
];

function vevent(uid: string, summary: string, start: string, location: string): string {
  return [
    "BEGIN:VEVENT",
    `DTEND;TZID=America/New_York:${start.replace(/T.*/, "T120000")}`,
    `DTSTART;TZID=America/New_York:${start}`,
    `LOCATION:${location}`,
    `SUMMARY:${summary}`,
    `UID:${uid}`,
    "END:VEVENT",
  ].join("\r\n");
}

const leddyIcs = [
  "BEGIN:VCALENDAR",
  // "Leddy" is split across a folded line on purpose
  vevent("5214", "Stick & Puck", "20261223T104500", "Gordon H. Paquette Ice Arena - 216 Led\r\n dy Park Road"),
  vevent("5215", "Stick & Puck", "20270701T104500", "216 Leddy Park Road"),
  vevent("9", "Public Skate", "20261223T090000", "216 Leddy Park Road"),
  vevent("10", "Stick & Puck", "20261223T090000", "Some Other Rink"),
  "END:VCALENDAR",
].join("\r\n");

const originalFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = originalFetch; });

function mockFetch({ leddyStatus = 200 } = {}) {
  globalThis.fetch = async (input: RequestInfo | URL) => {
    const url = input.toString();
    if (url.includes("cairnsarena.finnlyconnect.com")) return new Response(cairnsHtml);
    if (url.includes("vt3.mlschedules.com")) return Response.json(essexEvents);
    if (url.includes("burlingtonvt.gov")) return new Response(leddyIcs, { status: leddyStatus });
    throw new Error(`Unexpected fetch: ${url}`);
  };
}

test("the stick and puck scrapers only return stick and puck sessions at their own rink", async () => {
  mockFetch();
  const sessions = [
    ...await scrapeStickAndPuckCairns(),
    ...await scrapeStickAndPuckEssex(),
    ...await scrapeStickAndPuckLeddy(),
  ];
  assert.deepEqual(
    sessions.map(s => [s.sourceId, s.rink, s.team, new Date(s.eventStartTime).toISOString(), new Date(s.eventEndTime).toISOString()]),
    [
      ["stickandpuck-cairns-6716068", "Cairns 1", "Stick and Puck", "2026-12-23T21:00:00.000Z", "2026-12-23T22:00:00.000Z"],
      ["stickandpuck-essex-105790", "Essex", "Stick and Puck", "2026-12-24T16:15:00.000Z", "2026-12-24T17:45:00.000Z"],
      ["stickandpuck-leddy-5214", "Leddy", "Stick and Puck", "2026-12-23T15:45:00.000Z", "2026-12-23T17:00:00.000Z"],
      // Summer session: checks the EDT offset
      ["stickandpuck-leddy-5215", "Leddy", "Stick and Puck", "2027-07-01T14:45:00.000Z", "2027-07-01T16:00:00.000Z"],
    ],
  );
});

test("scrapeStickAndPuckLeddy throws when the calendar isn't available", async () => {
  mockFetch({ leddyStatus: 404 });
  await assert.rejects(scrapeStickAndPuckLeddy());
});
