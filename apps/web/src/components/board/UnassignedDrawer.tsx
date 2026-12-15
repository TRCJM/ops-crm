"use client";
import { useDraggable } from "@dnd-kit/core";
import { formatDate } from "@ops/shared";
import type { JobDoc } from "@/lib/types-web";
import { Empty, SERVICE_COLORS } from "../ui";

function urgency(job: JobDoc): { label: string; cls: string } {
  const t = job.Requested_Timeline?.toDate();
  if (!t) return { label: "No date", cls: "bg-slate-100 text-slate-600" };
  const days = Math.floor((t.getTime() - Date.now()) / 86_400_000);
  if (days < 0) return { label: "Overdue", cls: "bg-red-100 text-red-700" };
  if (days < 1) return { label: "Today", cls: "bg-orange-100 text-orange-700" };
  if (days < 3) return { label: `${days + 1}d`, cls: "bg-amber-100 text-amber-800" };
  return { label: `${days}d`, cls: "bg-slate-100 text-slate-600" };
}

export function JobCard({ job, onOpen }: { job: JobDoc; onOpen: (id: string) => void }) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({ id: `unassigned:${job.id}`, data: { job, fromUid: null } });
  const u = urgency(job);
  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      onClick={() => onOpen(job.id)}
      style={{ opacity: isDragging ? 0.4 : 1 }}
      className={`cursor-grab rounded-md border border-l-4 border-slate-200 p-2 text-xs shadow-sm ${SERVICE_COLORS[job.Service_Type] ?? "bg-white"}`}
      data-testid={`unassigned-${job.id}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="truncate font-semibold">{job.Client_Name || "New lead"}</span>
        <span className={`badge ${u.cls}`}>{u.label}</span>
      </div>
      <div className="mt-0.5 text-slate-600">{job.Service_Type} · {job.Estimated_Duration_Hours}h</div>
      {job.Requested_Timeline && <div className="text-slate-500">Wants: {formatDate(job.Requested_Timeline.toDate())}</div>}
      {job.Location_Address && <div className="truncate text-slate-500">{job.Location_Address}</div>}
    </div>
  );
}

/** Unassigned jobs, sorted by urgency (Requested_Timeline ascending). */
export function UnassignedDrawer({ jobs, open, onToggle, onOpen }: { jobs: JobDoc[]; open: boolean; onToggle: () => void; onOpen: (id: string) => void }) {
  return (
    <aside className={`shrink-0 transition-all ${open ? "w-72" : "w-10"}`}>
      <div className="card sticky top-16 flex max-h-[calc(100dvh-5rem)] flex-col">
        <button className="flex items-center justify-between border-b px-3 py-2 text-left text-sm font-semibold" onClick={onToggle} aria-expanded={open}>
          {open ? (
            <>
              <span>Unassigned <span className="badge bg-amber-100 text-amber-800">{jobs.length}</span></span>
              <span>«</span>
            </>
          ) : (
            <span title="Show unassigned jobs">» {jobs.length}</span>
          )}
        </button>
        {open && (
          <div className="flex-1 space-y-2 overflow-y-auto p-2">
            {jobs.length ? jobs.map((j) => <JobCard key={j.id} job={j} onOpen={onOpen} />) : <Empty>No unassigned jobs 🎉</Empty>}
          </div>
        )}
      </div>
    </aside>
  );
}
