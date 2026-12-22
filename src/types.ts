// Pseudo-team used for open stick and puck sessions, so they flow through the
// same calendar/table/filter code as real games.
export const STICK_AND_PUCK = "Stick and Puck";

export type Game = {
  eventStartTime: number;
  eventEndTime: number;
  rink: string;
  opponent: string;
  score: string;
  team: string;
  sourceId: string;
  cancelled?: boolean;
};

export type CairnsGame = {
  AccountName: string;
  EventTypeName?: string;
  EventStartTime: string;
  EventEndTime: string;
  FacilityName: string;
  EventId: string;
};