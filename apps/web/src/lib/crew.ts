"use client";
import { query, where } from "firebase/firestore";
import { toDateKey, type DailyLog } from "@ops/shared";
import { colRef, userRef } from "./data";
import { useCollection } from "./hooks";

export function useTodayLog(uid: string | undefined) {
  const today = toDateKey(new Date());
  const logs = useCollection<DailyLog>(
    uid ? query(colRef("dailyLogs"), where("Driver_ID", "==", userRef(uid)), where("Date", "==", today)) : null,
    `log-${uid}-${today}`,
  );
  return { log: logs.data[0] ?? null, loading: logs.loading, today };
}

const PASSENGER_KEY = (d: string) => `crew-passenger-${d}`;
export const isPassengerToday = (d: string) => typeof window !== "undefined" && localStorage.getItem(PASSENGER_KEY(d)) === "1";
export const setPassengerToday = (d: string) => localStorage.setItem(PASSENGER_KEY(d), "1");
