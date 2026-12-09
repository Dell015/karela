/** Day and time pickers for cleanups (no app imports, so tests can load it). */

/** "Sat, Dec 12 · 6:00 AM" in the phone's own time zone. */
export const formatMeetAt = (iso: string) => {
  const d = new Date(iso);
  const day = d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" });
  const time = d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  return `${day} · ${time}`;
};

/** The next `count` days starting tomorrow, at local midnight. */
export const nextDays = (count: number, from = new Date()) =>
  Array.from({ length: count }, (_, i) => new Date(from.getFullYear(), from.getMonth(), from.getDate() + i + 1));

/** Cleanups are mornings or late afternoons, when it's cooler. */
export const MEET_HOURS = [6, 7, 8, 16, 17];

export const meetAt = (day: Date, hour: number) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), hour, 0, 0, 0);

export const hourLabel = (hour: number) =>
  new Date(2000, 0, 1, hour).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
