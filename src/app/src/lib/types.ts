// Zelfde vorm als de structs in hub-core (week.rs, status.rs, links.rs).
// Verandert daar een veld, dan moet het hier ook veranderen.

export type ColorName = "blue" | "green" | "indigo" | "purple" | "pink" | "orange" | "teal" | "brown";

export type WeekItem = {
  source: string;
  kind: string;
  course: string;
  color: ColorName;
  title: string;
  description: string | null;
  location: string | null;
  url: string | null;
  is_deadline: boolean;
  start_time: string | null;
  end_time: string | null;
  start_minute: number | null;
  end_minute: number | null;
  lane: number;
  lanes: number;
};

export type DayView = { date: string; is_today: boolean; top: WeekItem[]; timed: WeekItem[] };
export type WeekView = { start: string; week_number: number; first_hour: number; last_hour: number; days: DayView[] };
export type MonthView = { month: string; weeks: WeekView[] };

export type StatusView = { name: string; state: "ok" | "old" | "failed" | "never"; label: string; short: string };
export type Overview = { settings_path: string; problem: string | null; feeds: StatusView[]; needs_sync: boolean };

export type Link = {
  id: number;
  name: string;
  url: string;
  group: string;
  favorite: boolean;
  color: ColorName;
  letter: string;
};

export type Place = "agenda" | "links";
export type CalendarView = "week" | "month";

/** Wat de popover nodig heeft: het item, de dag en waar het blok op het scherm staat. */
export type Selection = { item: WeekItem; date: string; anchor: DOMRect };
