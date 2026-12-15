"use client";
import { useEffect, useState } from "react";
import { collection, doc, onSnapshot, query, setDoc, where } from "firebase/firestore";
import { DAYS, addDays, formatDate, parseDateKey, wallTimeToDate, weekStartKey, type Availability, type DayOfWeek, type Locks } from "@ops/shared";
import { db } from "@/lib/firebase";
import { useAuth } from "@/lib/auth";
import { docRef, errorMessage, ts } from "@/lib/data";
import { useDocument } from "@/lib/hooks";
import { toast } from "@/components/ui";

type Row = { Is_Available: boolean; Start_Time: string; End_Time: string; Locked_At: unknown };
const DEFAULT_ROW: Row = { Is_Available: false, Start_Time: "08:00", End_Time: "17:00", Locked_At: null };

/** Weekly availability. Locks Thursdays 11 PM Pacific for the next week; later weeks stay editable. */
export default function AvailabilityPage() {
  const { user } = useAuth();
  const locks = useDocument<Locks>(docRef("system", "locks"), "locks");
  const thisWeek = weekStartKey(new Date());
  const [week, setWeek] = useState(addDays(thisWeek, 7));
  const [rows, setRows] = useState<Record<string, Row>>({});
  const lockedThrough = locks.data?.lockedThroughWeekStart ?? thisWeek;
  const locked = week <= lockedThrough;

  useEffect(() => {
    if (!user) return;
    return onSnapshot(query(collection(db, "Users", user.uid, "Availability"), where("Week_Start", "==", week)), (snap) => {
      const m: Record<string, Row> = {};
      snap.docs.forEach((d) => {
        const a = d.data() as Availability;
        m[a.Day_Of_Week] = { Is_Available: a.Is_Available, Start_Time: a.Start_Time, End_Time: a.End_Time, Locked_At: a.Locked_At };
      });
      setRows(m);
    });
  }, [user, week]);

  async function save(day: DayOfWeek, patch: Partial<Row>) {
    if (!user || locked) return;
    const next = { ...DEFAULT_ROW, ...rows[day], ...patch };
    if (next.Is_Available && next.End_Time <= next.Start_Time) return toast("End time must be after start time");
    setRows({ ...rows, [day]: next });
    const { year, month, day: d } = parseDateKey(week);
    try {
      await setDoc(doc(db, "Users", user.uid, "Availability", `${week}_${day}`), {
        Week_Start_Date: ts(wallTimeToDate(year, month, d, 0, 0)),
        Week_Start: week,
        Day_Of_Week: day,
        Start_Time: next.Start_Time,
        End_Time: next.End_Time,
        Is_Available: next.Is_Available,
        Locked_At: null,
      });
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold">My availability</h1>
      <div className="flex items-center justify-between">
        <button className="btn-secondary px-3" onClick={() => setWeek(addDays(week, -7))} disabled={week <= thisWeek}>‹</button>
        <div className="text-center text-sm">
          <div className="font-medium">Week of {formatDate(new Date(week + "T12:00:00"))}</div>
          <div className={locked ? "text-red-600" : "text-emerald-700"}>{locked ? "🔒 Locked" : "Editable until Thu 11 PM before this week"}</div>
        </div>
        <button className="btn-secondary px-3" onClick={() => setWeek(addDays(week, 7))}>›</button>
      </div>
      <div className="card divide-y">
        {DAYS.map((day, i) => {
          const r = { ...DEFAULT_ROW, ...rows[day] };
          return (
            <div key={day} className="flex items-center gap-2 p-3">
              <div className="w-20 text-sm">
                <div className="font-medium">{day}</div>
                <div className="text-xs text-slate-500">{addDays(week, i).slice(5)}</div>
              </div>
              <label className="flex items-center gap-1 text-sm">
                <input type="checkbox" className="h-5 w-5" disabled={locked} checked={r.Is_Available} onChange={(e) => save(day, { Is_Available: e.target.checked })} />
                Available
              </label>
              {r.Is_Available && (
                <div className="ml-auto flex items-center gap-1">
                  <input className="input w-24 py-1" type="time" disabled={locked} value={r.Start_Time} onChange={(e) => save(day, { Start_Time: e.target.value })} />
                  <span>–</span>
                  <input className="input w-24 py-1" type="time" disabled={locked} value={r.End_Time} onChange={(e) => save(day, { End_Time: e.target.value })} />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
