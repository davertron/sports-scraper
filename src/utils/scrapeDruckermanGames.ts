import type { CairnsGame, Game } from "../types.ts";
import { toUTCMillis } from "./formatters.ts";
import { fetchCairnsSchedule, fetchEssexSchedule } from "./rinkSchedules.ts";
import type { EssexEvent } from "./rinkSchedules.ts";

async function fetchCairnsEvents(): Promise<CairnsGame[]> {
  return (await fetchCairnsSchedule()).filter(game => game.AccountName === "Druckerman");
}

async function fetchEssexEvents(): Promise<EssexEvent[]> {
  return await fetchEssexSchedule("Howard");
}

export async function scrapeDruckermanCairns(): Promise<Game[]> {
  return (await fetchCairnsEvents()).map(game => ({
    rink: game.FacilityName.replace("Rink", "Cairns"),
    eventStartTime: toUTCMillis(game.EventStartTime),
    eventEndTime: toUTCMillis(game.EventEndTime),
    sourceId: "cairns-" + game.EventId,
    opponent: "",
    score: "",
    team: "Druckerman",
  }));
}

export async function scrapeDruckermanEssex(): Promise<Game[]> {
  return (await fetchEssexEvents()).map(event => ({
    rink: "Essex",
    eventStartTime: toUTCMillis(event.start),
    eventEndTime: toUTCMillis(event.end),
    sourceId: "essex-" + event.id,
    opponent: "",
    score: "",
    team: "Druckerman",
  }));
}

export async function scrapeDruckermanGames({raw}: {raw?: boolean} = {}): Promise<Game[] | (CairnsGame | EssexEvent)[]> {
  if (raw) {
    return [...await fetchCairnsEvents(), ...await fetchEssexEvents()];
  }

  const [cairnsGames, essexGames] = await Promise.all([scrapeDruckermanCairns(), scrapeDruckermanEssex()]);
  return [...cairnsGames, ...essexGames]
    .sort((a, b) => a.eventStartTime - b.eventStartTime);
}
