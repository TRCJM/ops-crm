"use client";
import Link from "next/link";
import { useState } from "react";
import { orderBy, query, where } from "firebase/firestore";
import { formatDate, formatTime } from "@ops/shared";
import { useAuth } from "@/lib/auth";
import { colRef, userRef } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import { isPassengerToday, setPassengerToday, useTodayLog } from "@/lib/crew";
import type { JobDoc } from "@/lib/types-web";
import { Empty, SERVICE_COLORS, StatusBadge } from "@/components/ui";

function JobRow({ job }: { job: JobDoc }) {
  return (
    <Link href={`/crew/job?id=${job.id}`} className={`card block border-l-4 p-3 ${SERVICE_COLORS[job.Service_Type]}`} data-testid={`crew-job-${job.id}`}>
      <div className="flex items-center justify-between">
        <span className="font-semibold">{job.Client_Name || "Client"}</span>
        <StatusBadge status={job.Status} />
      </div>
      <div className="text-sm text-slate-600">{job.Service_Type} · {job.Estimated_Duration_Hours}h</div>
      {job.Arrival_Window_Start && (
        <div className="text-sm text-slate-600">
          Arrive {formatTime(job.Arrival_Window_Start.toDate())}
          {job.Arrival_Window_End && `–${formatTime(job.Arrival_Window_End.toDate())}`}
        </div>
      )}
      {job.Location_Address && <div className="truncate text-xs text-slate-500">{job.Location_Address}</div>}
    </Link>
  );
}

export default function CrewToday() {
  const { user } = useAuth();
  const { log, loading, today } = useTodayLog(user?.uid);
  const [passenger, setPassenger] = useState(() => isPassengerToday(today));
  const jobs = useCollection<JobDoc>(
    user ? query(colRef("jobs"), where("Assigned_Crew", "array-contains", userRef(user.uid)), where("Scheduled_Date", ">=", today), orderBy("Scheduled_Date", "asc")) : null,
    `crew-jobs-${user?.uid}-${today}`,
  );
  const todays = jobs.data.filter((j) => j.Scheduled_Date === today).sort((a, b) => (a.Arrival_Window_Start?.toMillis() ?? 0) - (b.Arrival_Window_Start?.toMillis() ?? 0));
  const upcoming = jobs.data.filter((j) => j.Scheduled_Date > today).slice(0, 10);

  return (
    <div className="space-y-4">
      {!loading && !log && !passenger && (
        <div className="card space-y-2 border-amber-300 bg-amber-50 p-4">
          <div className="font-medium">Start of shift</div>
          <p className="text-sm text-slate-700">Drivers must complete the pre-trip inspection and enter the starting odometer before driving.</p>
          <div className="flex gap-2">
            <Link href="/crew/log" className="btn-primary flex-1">I&apos;m driving — start vehicle log</Link>
            <button className="btn-secondary" onClick={() => { setPassengerToday(today); setPassenger(true); }}>Passenger</button>
          </div>
        </div>
      )}
      {log && !log.Shift_Ended_At && (
        <Link href="/crew/log" className="card block p-3 text-sm">🚚 Truck {log.Truck_ID} · start odometer {log.Start_Odometer.toLocaleString()} — <span className="text-brand-700">end shift →</span></Link>
      )}
      <section>
        <h1 className="mb-2 text-lg font-semibold">Today · {formatDate(new Date())}</h1>
        <div className="space-y-2">
          {todays.map((j) => <JobRow key={j.id} job={j} />)}
          {!jobs.loading && !todays.length && <Empty>No jobs assigned today.</Empty>}
        </div>
      </section>
      {upcoming.length > 0 && (
        <section>
          <h2 className="mb-2 font-medium text-slate-600">Upcoming</h2>
          <div className="space-y-2">
            {upcoming.map((j) => (
              <div key={j.id}>
                <div className="mb-0.5 text-xs text-slate-500">{formatDate(new Date(j.Scheduled_Date + "T12:00:00"))}</div>
                <JobRow job={j} />
              </div>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
