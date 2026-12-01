import {
  addDays,
  addMonths,
  differenceInMinutes,
  format,
  isAfter,
  isWeekend,
  parse,
  parseISO,
} from "date-fns";
import type { OfficeOrder } from "@/store/cto-store";

export type OtScheduleMode = "consecutive" | "custom_dates" | "weekly_pattern";

export const WEEKDAY_OPTIONS = [
  { day: 0, label: "Sun" },
  { day: 1, label: "Mon" },
  { day: 2, label: "Tue" },
  { day: 3, label: "Wed" },
  { day: 4, label: "Thu" },
  { day: 5, label: "Fri" },
  { day: 6, label: "Sat" },
] as const;

export const SCHEDULE_MODE_LABELS: Record<OtScheduleMode, string> = {
  consecutive: "Consecutive Date Range (Every Day)",
  custom_dates: "Alternating / Custom Dates (Pick Dates)",
  weekly_pattern: "Days of Week Pattern (MWF, Weekends, etc.)",
};

/** Compute net daily work hours from HH:mm start/end times minus break minutes. */
export function calculateNetDailyHours(
  startTime: string,
  endTime: string,
  breakMinutes = 0
): number {
  if (!startTime || !endTime) return 0;
  try {
    const start = parse(startTime.slice(0, 5), "HH:mm", new Date());
    const end = parse(endTime.slice(0, 5), "HH:mm", new Date());
    if (end <= start) return 0;
    const netMinutes = Math.max(0, differenceInMinutes(end, start) - Math.max(0, breakMinutes));
    return Number((netMinutes / 60).toFixed(2));
  } catch {
    return 0;
  }
}

/** Deduplicate, sort, and cap YYYY-MM-DD schedule dates cleanly. */
export function normalizeIsoDates(dates: string[]): string[] {
  return Array.from(new Set(dates.filter(Boolean))).sort().slice(0, 120);
}

/** Generate matching YYYY-MM-DD dates inside a range for specific JS weekday numbers (0=Sun..6=Sat). */
export function generateDatesByWeekdays(
  startDate: string,
  endDate: string,
  weekdays: number[]
): string[] {
  if (!startDate || weekdays.length === 0) return [];
  try {
    const start = parseISO(startDate);
    const end = endDate ? parseISO(endDate) : start;
    if (isAfter(start, end)) return [];
    const allowed = new Set(weekdays);
    const result: string[] = [];
    let curr = start;
    let guard = 0;
    while (curr <= end && guard < 180) {
      if (allowed.has(curr.getDay())) {
        result.push(format(curr, "yyyy-MM-dd"));
      }
      curr = addDays(curr, 1);
      guard++;
    }
    return result.slice(0, 120);
  } catch {
    return [];
  }
}

/** Generate alternating (every second day) YYYY-MM-DD dates from startDate through endDate. */
export function generateAlternatingDates(startDate: string, endDate: string): string[] {
  if (!startDate) return [];
  try {
    const start = parseISO(startDate);
    const end = endDate ? parseISO(endDate) : start;
    if (isAfter(start, end)) return [];
    const result: string[] = [];
    let curr = start;
    while (curr <= end && result.length < 120) {
      result.push(format(curr, "yyyy-MM-dd"));
      curr = addDays(curr, 2);
    }
    return result;
  } catch {
    return [];
  }
}

/** Format an Office Order's authorized OT dates into a concise human-readable label. */
export function formatOtScheduleSummary(oo: OfficeOrder): string | null {
  if (oo.ot_dates && oo.ot_dates.length > 0) {
    const sorted = normalizeIsoDates(oo.ot_dates);
    if (sorted.length <= 3) {
      return (
        sorted.map((d) => format(parseISO(d), "MMM d")).join(", ") +
        `, ${format(parseISO(sorted[sorted.length - 1]), "yyyy")}`
      );
    }
    return `${sorted.length} scheduled dates (${format(parseISO(sorted[0]), "MMM d")} – ${format(parseISO(sorted[sorted.length - 1]), "MMM d, yyyy")})`;
  }
  if (!oo.ot_start_date) return null;
  const startLabel = format(parseISO(oo.ot_start_date), "MMM d, yyyy");
  if (oo.ot_end_date && oo.ot_end_date !== oo.ot_start_date) {
    return `${startLabel} – ${format(parseISO(oo.ot_end_date), "MMM d, yyyy")}`;
  }
  return startLabel;
}

/** Preview total days, raw work hours, and accumulated CTO credits (with 1.5x holiday/weekend multiplier). */
export function calculateCtoPreview(
  startDate: string,
  endDate: string,
  dailyHours: number,
  isHoliday = false,
  otDates?: string[],
  otHolidayDates?: string[]
) {
  if (dailyHours <= 0) {
    return { days: 0, workHours: 0, ctoHours: 0, specialDays: 0 };
  }
  try {
    const holidaySet = new Set(otHolidayDates || []);
    if (otDates && otDates.length > 0) {
      const normalized = normalizeIsoDates(otDates);
      let workHours = 0;
      let ctoHours = 0;
      let specialDays = 0;
      for (const dateStr of normalized) {
        const d = parseISO(dateStr);
        const isSpecial = isWeekend(d) || isHoliday || holidaySet.has(dateStr);
        if (isSpecial) specialDays++;
        workHours += dailyHours;
        ctoHours += dailyHours * (isSpecial ? 1.5 : 1.0);
      }
      return {
        days: normalized.length,
        workHours: Number(workHours.toFixed(2)),
        ctoHours: Number(ctoHours.toFixed(2)),
        specialDays,
      };
    }
    if (!startDate) {
      return { days: 0, workHours: 0, ctoHours: 0, specialDays: 0 };
    }
    const start = parseISO(startDate);
    const end = endDate ? parseISO(endDate) : start;
    if (isAfter(start, end)) {
      return { days: 0, workHours: 0, ctoHours: 0, specialDays: 0 };
    }
    let curr = start;
    let days = 0;
    let workHours = 0;
    let ctoHours = 0;
    let specialDays = 0;
    while (curr <= end && days < 90) {
      days++;
      const dateStr = format(curr, "yyyy-MM-dd");
      const isSpecial = isWeekend(curr) || isHoliday || holidaySet.has(dateStr);
      if (isSpecial) specialDays++;
      workHours += dailyHours;
      ctoHours += dailyHours * (isSpecial ? 1.5 : 1.0);
      curr = addDays(curr, 1);
    }
    return {
      days,
      workHours: Number(workHours.toFixed(2)),
      ctoHours: Number(ctoHours.toFixed(2)),
      specialDays,
    };
  } catch {
    return { days: 0, workHours: 0, ctoHours: 0, specialDays: 0 };
  }
}

export type OfficeOrderFormState = {
  memo_number: string;
  subject: string;
  description: string;
  date_issued: string;
  valid_from: string;
  valid_until: string;
  ot_start_date: string;
  ot_end_date: string;
  ot_schedule_mode: OtScheduleMode;
  ot_dates: string[];
  ot_holiday_dates: string[];
  ot_weekdays: number[];
  ot_start_time: string;
  ot_end_time: string;
  break_minutes: string;
  is_holiday: boolean;
  is_active: boolean;
  user_ids: string[];
};

export function createInitialOfficeOrderForm(): OfficeOrderFormState {
  const today = new Date();
  return {
    memo_number: "",
    subject: "",
    description: "",
    date_issued: format(today, "yyyy-MM-dd"),
    valid_from: format(today, "yyyy-MM-dd"),
    valid_until: format(addMonths(today, 12), "yyyy-MM-dd"),
    ot_start_date: "",
    ot_end_date: "",
    ot_schedule_mode: "consecutive",
    ot_dates: [],
    ot_holiday_dates: [],
    ot_weekdays: [1, 3, 5],
    ot_start_time: "",
    ot_end_time: "",
    break_minutes: "0",
    is_holiday: false,
    is_active: true,
    user_ids: [],
  };
}
