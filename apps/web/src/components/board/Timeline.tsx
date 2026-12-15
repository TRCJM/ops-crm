"use client";
import { useRef, useState } from "react";
import { useDraggable, useDroppable } from "@dnd-kit/core";
import { hhmmToMinutes, minutesOfDay, minutesToHhmm } from "@ops/shared";
import type { AvailabilityDoc, JobDoc, UserDoc } from "@/lib/types-web";
import { SERVICE_COLORS, StatusBadge } from "../ui";

export const DAY_START = 6 * 60;
export const DAY_END = 22 * 60;
export const SLOT_MIN = 15;
export const SLOT_PX = 14;
export const GRID_HEIGHT = ((DAY_END - DAY_START) / SLOT_MIN) * SLOT_PX;

export const minToPx = (min: number) => ((min - DAY_START) / SLOT_MIN) * SLOT_PX;
export const pxToMin = (px: number) => DAY_START + Math.round(px / SLOT_PX) * SLOT_MIN;

export function jobStartMin(job: JobDoc): number {
  return job.Arrival_Window_Start ? minutesOfDay(job.Arrival_Window_Start.toDate()) : 8 * 60;
}
export function jobEndMin(job: JobDoc): number {
  return jobStartMin(job) + Math.round((job.Estimated_Duration_Hours || 1) * 60);
}

/** Available [start,end] minute ranges for a crew member on the day (empty = unavailable all day). */
export function availableRanges(av: AvailabilityDoc | undefined): [number, number][] {
  if (!av || !av.Is_Available) return [];
  return [[hhmmToMinutes(av.Start_Time), hhmmToMinutes(av.End_Time)]];
}

/** Assigns overlapping jobs to side-by-side lanes so none are hidden. */
export function layoutLanes(jobs: JobDoc[]): Map<string, { lane: number; lanes: number }> {
  const sorted = [...jobs].sort((a, b) => jobStartMin(a) - jobStartMin(b));
  const out = new Map<string, { lane: number; lanes: number }>();
  let cluster: { id: string; lane: number }[] = [];
  let laneEnds: number[] = [];
  let clusterEnd = -1;
  const flush = () => {
    cluster.forEach((c) => out.set(c.id, { lane: c.lane, lanes: laneEnds.length }));
    cluster = [];
    laneEnds = [];
  };
  for (const j of sorted) {
    const s = jobStartMin(j), e = jobEndMin(j);
    if (s >= clusterEnd) flush();
    let lane = laneEnds.findIndex((end) => end <= s);
    if (lane === -1) lane = laneEnds.push(e) - 1;
    else laneEnds[lane] = e;
    cluster.push({ id: j.id, lane });
    clusterEnd = Math.max(clusterEnd, e);
  }
  flush();
  return out;
}

export function fitsAvailability(av: AvailabilityDoc | undefined, start: number, end: number): boolean {
  return availableRanges(av).some(([a, b]) => start >= a && end <= b);
}

function JobBlock({ job, crewUid, lane, lanes, onOpen, onResize }: { job: JobDoc; crewUid: string; lane: number; lanes: number; onOpen: (id: string) => void; onResize: (job: JobDoc, hours: number) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: `job:${job.id}:${crewUid}`,
    data: { job, fromUid: crewUid },
  });
  const [resizeDy, setResizeDy] = useState(0);
  const startY = useRef<number | null>(null);
  const start = jobStartMin(job);
  const baseH = Math.max(SLOT_PX, ((job.Estimated_Duration_Hours || 1) * 60 * SLOT_PX) / SLOT_MIN);
  const height = Math.max(SLOT_PX, baseH + resizeDy);

  const onPointerDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    startY.current = e.clientY;
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (startY.current !== null) setResizeDy(Math.round((e.clientY - startY.current) / SLOT_PX) * SLOT_PX);
  };
  const onPointerUp = () => {
    if (startY.current === null) return;
    startY.current = null;
    const hours = Math.max(0.25, Math.round((height / SLOT_PX) * SLOT_MIN) / 60);
    setResizeDy(0);
    if (hours !== job.Estimated_Duration_Hours) onResize(job, hours);
  };

  return (
    <div
      ref={setNodeRef}
      style={{ top: minToPx(start), height, zIndex: 1, opacity: isDragging ? 0.4 : 1, left: `calc(${(lane / lanes) * 100}% + 2px)`, width: `calc(${100 / lanes}% - 4px)` }}
      className={`absolute overflow-hidden rounded-md border border-l-4 border-slate-200 px-1.5 py-1 text-[11px] leading-tight shadow-sm ${SERVICE_COLORS[job.Service_Type] ?? "bg-white"} ${job.At_Risk_Flag ? "ring-2 ring-red-500" : ""}`}
      data-testid={`job-block-${job.id}`}
    >
      <div {...listeners} {...attributes} className="h-full cursor-grab active:cursor-grabbing" onDoubleClick={() => onOpen(job.id)} onClick={() => onOpen(job.id)}>
        <div className="flex items-center justify-between gap-1">
          <span className="truncate font-semibold">{job.Client_Name || "Client"}</span>
          <span className="shrink-0 text-slate-500">{minutesToHhmm(start)}</span>
        </div>
        <div className="truncate text-slate-600">{job.Service_Type} · {job.Estimated_Duration_Hours}h</div>
        {height > 3 * SLOT_PX && <div className="mt-0.5"><StatusBadge status={job.Status} /></div>}
      </div>
      <div
        className="absolute inset-x-0 bottom-0 h-2 cursor-ns-resize bg-transparent hover:bg-slate-400/40"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        aria-label="Resize duration"
      />
    </div>
  );
}

function CrewColumn({
  crew,
  jobs,
  availability,
  onOpen,
  onResize,
}: {
  crew: UserDoc;
  jobs: JobDoc[];
  availability: AvailabilityDoc | undefined;
  onOpen: (id: string) => void;
  onResize: (job: JobDoc, hours: number) => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${crew.id}`, data: { uid: crew.id } });
  const ranges = availableRanges(availability);
  const lanes = layoutLanes(jobs);
  // Gray out everything outside available ranges.
  const blocks: [number, number][] = [];
  let cursor = DAY_START;
  for (const [a, b] of ranges) {
    if (a > cursor) blocks.push([cursor, Math.min(a, DAY_END)]);
    cursor = Math.max(cursor, b);
  }
  if (cursor < DAY_END) blocks.push([cursor, DAY_END]);

  return (
    <div ref={setNodeRef} className={`relative border-r border-slate-200 ${isOver ? "bg-brand-50" : ""}`} style={{ height: GRID_HEIGHT }} data-testid={`crew-col-${crew.id}`}>
      {blocks.map(([a, b]) => (
        <div key={a} className="unavailable absolute inset-x-0" style={{ top: minToPx(a), height: minToPx(b) - minToPx(a) }} title="Unavailable" />
      ))}
      {Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => (
        <div key={i} className="pointer-events-none absolute inset-x-0 border-t border-slate-100" style={{ top: i * 4 * SLOT_PX }} />
      ))}
      {jobs.map((j) => {
        const l = lanes.get(j.id) ?? { lane: 0, lanes: 1 };
        return <JobBlock key={j.id} job={j} crewUid={crew.id} lane={l.lane} lanes={l.lanes} onOpen={onOpen} onResize={onResize} />;
      })}
    </div>
  );
}

export function Timeline({
  crew,
  jobs,
  availability,
  onOpen,
  onResize,
}: {
  crew: UserDoc[];
  jobs: JobDoc[];
  availability: Record<string, AvailabilityDoc | undefined>;
  onOpen: (id: string) => void;
  onResize: (job: JobDoc, hours: number) => void;
}) {
  const cols = `64px repeat(${Math.max(crew.length, 1)}, minmax(150px, 1fr))`;
  return (
    <div className="card overflow-x-auto">
      <div className="sticky top-0 z-10 grid border-b border-slate-200 bg-white" style={{ gridTemplateColumns: cols }}>
        <div />
        {crew.map((c) => {
          const av = availability[c.id];
          return (
            <div key={c.id} className="border-l border-slate-200 px-2 py-2 text-sm">
              <div className="truncate font-medium">{c.Full_Name}</div>
              <div className="text-[11px] text-slate-500">{av?.Is_Available ? `${av.Start_Time}–${av.End_Time}` : av ? "Unavailable" : "No availability submitted"}</div>
            </div>
          );
        })}
        {!crew.length && <div className="px-3 py-2 text-sm text-slate-500">No active field crew. Add crew under Team.</div>}
      </div>
      <div className="grid" style={{ gridTemplateColumns: cols }}>
        <div className="relative border-r border-slate-200" style={{ height: GRID_HEIGHT }}>
          {Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => (
            <div key={i} className="absolute right-1 -translate-y-1/2 text-[10px] text-slate-400" style={{ top: i * 4 * SLOT_PX }}>
              {i === 0 ? "" : minutesToHhmm(DAY_START + i * 60)}
            </div>
          ))}
        </div>
        {crew.map((c) => (
          <CrewColumn
            key={c.id}
            crew={c}
            availability={availability[c.id]}
            jobs={jobs.filter((j) => j.Assigned_Crew?.some((r) => r.id === c.id))}
            onOpen={onOpen}
            onResize={onResize}
          />
        ))}
      </div>
    </div>
  );
}
