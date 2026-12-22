import type { CairnsGame, Game } from "../types.ts";
import { toUTCMillis } from "./formatters.ts";
import { fetchCairnsSchedule, fetchEssexSchedule } from "./rinkSchedules.ts";
import type { EssexEvent } from "./rinkSchedules.ts";

export async function scrapeDruckermanGames({raw}: {raw?: boolean} = {}): Promise<Game[] | (CairnsGame | EssexEvent)[]> {
  const cairnsEvents = (await fetchCairnsSchedule())
    .filter(game => game.AccountName === "Druckerman");
  const essexEvents = await fetchEssexSchedule("Howard");

  if (raw) {
    return [...cairnsEvents, ...essexEvents];
  }

  const cairnsGames: Game[] = cairnsEvents.map(game => ({
    rink: game.FacilityName.replace("Rink", "Cairns"),
    eventStartTime: toUTCMillis(game.EventStartTime),
    eventEndTime: toUTCMillis(game.EventEndTime),
    sourceId: "cairns-" + game.EventId,
    opponent: "",
    score: "",
    team: "Druckerman",
  }));

  const essexGames: Game[] = essexEvents.map(event => ({
    rink: "Essex",
    eventStartTime: toUTCMillis(event.start),
    eventEndTime: toUTCMillis(event.end),
    sourceId: "essex-" + event.id,
    opponent: "",
    score: "",
    team: "Druckerman",
  }));

  return [...cairnsGames, ...essexGames]
    .sort((a, b) => a.eventStartTime - b.eventStartTime);
}
