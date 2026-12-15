import type { JobCosting, LineItem, Settings } from "./types";

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function lineItemsTotal(items: LineItem[]): number {
  return round2(items.reduce((s, i) => s + (Number(i.quantity) || 0) * (Number(i.unitPrice) || 0), 0));
}

/** Hours between labor start and end (0 if incomplete). */
export function laborHours(start: Date | null, end: Date | null): number {
  if (!start || !end) return 0;
  return Math.max(0, (end.getTime() - start.getTime()) / 3_600_000);
}

/** Labor cost = hours on site × sum of assigned crew hourly wages. */
export function laborCost(hours: number, wages: number[]): number {
  return round2(hours * wages.reduce((s, w) => s + (Number(w) || 0), 0));
}

export function mileageCost(miles: number, rate: number): number {
  return round2(miles * rate);
}

export function overheadCost(
  settings: Pick<Settings, "Overhead_Mode" | "Overhead_Value">,
  revenue: number,
  hours: number,
): number {
  switch (settings.Overhead_Mode) {
    case "percent_revenue":
      return round2((revenue * settings.Overhead_Value) / 100);
    case "flat_per_job":
      return round2(settings.Overhead_Value);
    case "per_hour":
    default:
      return round2(hours * settings.Overhead_Value);
  }
}

export interface ProfitSummary {
  revenue: number;
  totalCost: number;
  netProfit: number;
  /** Percentage of revenue, or null when revenue is 0. */
  marginPct: number | null;
}

/** Net Profit = Revenue − (Labor + Materials + Mileage + Overhead). */
export function profit(revenue: number, c: Pick<JobCosting, "Total_Labor_Cost" | "Total_Materials_Cost" | "Mileage_Cost" | "Overhead_Cost">): ProfitSummary {
  const totalCost = round2(
    (c.Total_Labor_Cost || 0) + (c.Total_Materials_Cost || 0) + (c.Mileage_Cost || 0) + (c.Overhead_Cost || 0),
  );
  const netProfit = round2((revenue || 0) - totalCost);
  const marginPct = revenue ? round2((netProfit / revenue) * 100) : null;
  return { revenue: round2(revenue || 0), totalCost, netProfit, marginPct };
}

export const METERS_PER_MILE = 1609.344;
export const metersToMiles = (m: number) => round2(m / METERS_PER_MILE);

export function formatMoney(n: number): string {
  return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
}
