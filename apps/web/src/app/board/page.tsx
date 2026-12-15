"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { DndContext, DragOverlay, PointerSensor, useSensor, useSensors, type DragEndEvent, type DragStartEvent } from "@dnd-kit/core";
import { doc, onSnapshot, orderBy, query, updateDoc, where } from "firebase/firestore";
import { addDays, dayLabel, formatDate, parseDateKey, toDateKey, wallTimeToDate, weekStartOfKey } from "@ops/shared";
import { db } from "@/lib/firebase";
import { colRef, docRef, errorMessage, ts, userRef } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import type { AvailabilityDoc, ClientDoc, JobDoc, UserDoc } from "@/lib/types-web";
import { DAY_END, DAY_START, SLOT_MIN, SLOT_PX, Timeline, fitsAvailability, jobEndMin, jobStartMin } from "@/components/board/Timeline";
import { UnassignedDrawer } from "@/components/board/UnassignedDrawer";
import { JobPanel } from "@/components/board/JobPanel";
import { ClientForm } from "@/components/forms/ClientForm";
import { JobForm } from "@/components/forms/JobForm";
import { Modal, toast } from "@/components/ui";

function useAvailability(crew: UserDoc[], date: string) {
  const [map, setMap] = useState<Record<string, AvailabilityDoc | undefined>>({});
  const key = crew.map((c) => c.id).join(",") + date;
  useEffect(() => {
    setMap({});
    const id = `${weekStartOfKey(date)}_${dayLabel(date)}`;
    const unsubs = crew.map((c) =>
      onSnapshot(doc(db, "Users", c.id, "Availability", id), (s) =>
        setMap((m) => ({ ...m, [c.id]: s.exists() ? ({ id: s.id, ...s.data() } as AvailabilityDoc) : undefined })),
      ),
    );
    return () => unsubs.forEach((u) => u());
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return map;
}

function Search({ clients, jobs, onOpen }: { clients: ClientDoc[]; jobs: JobDoc[]; onOpen: (id: string) => void }) {
  const [q, setQ] = useState("");
  const router = useRouter();
  const s = q.trim().toLowerCase();
  const clientHits = s ? clients.filter((c) => [c.Full_Name, c.Company_Name, c.Phone_Number, c.Email].some((v) => v?.toLowerCase().includes(s))).slice(0, 6) : [];
  const jobHits = s ? jobs.filter((j) => [j.Client_Name, j.Location_Address, j.Job_Notes].some((v) => v?.toLowerCase().includes(s))).slice(0, 6) : [];
  return (
    <div className="relative w-72">
      <input className="input" placeholder="Search clients, jobs, phone…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Global search" />
      {s && (
        <div className="card absolute z-40 mt-1 max-h-80 w-full overflow-y-auto p-1 text-sm">
          {clientHits.map((c) => (
            <button key={c.id} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100" onClick={() => router.push(`/board/clients?id=${c.id}`)}>
              👤 {c.Full_Name || c.Company_Name} <span className="text-xs text-slate-500">{c.Phone_Number}</span>
            </button>
          ))}
          {jobHits.map((j) => (
            <button key={j.id} className="block w-full rounded px-2 py-1.5 text-left hover:bg-slate-100" onClick={() => { onOpen(j.id); setQ(""); }}>
              📋 {j.Client_Name} <span className="text-xs text-slate-500">{j.Service_Type} · {j.Status}</span>
            </button>
          ))}
          {!clientHits.length && !jobHits.length && <div className="px-2 py-1.5 text-slate-500">No matches</div>}
        </div>
      )}
    </div>
  );
}

function Board() {
  const params = useSearchParams();
  const router = useRouter();
  const date = params.get("date") || toDateKey(new Date());
  const setDate = (d: string) => router.replace(`/board?date=${d}`);
  const [openJob, setOpenJob] = useState<string | null>(params.get("job"));
  const [drawer, setDrawer] = useState(true);
  const [modal, setModal] = useState<"client" | "job" | null>(null);
  const [dragging, setDragging] = useState<JobDoc | null>(null);

  const crewQ = useCollection<UserDoc>(query(colRef("users"), where("Role", "==", "Field_Crew"), where("Active", "==", true)), "crew");
  const crew = useMemo(() => [...crewQ.data].sort((a, b) => a.Full_Name.localeCompare(b.Full_Name)), [crewQ.data]);
  const dayJobs = useCollection<JobDoc>(query(colRef("jobs"), where("Scheduled_Date", "==", date)), `jobs-${date}`);
  const unassigned = useCollection<JobDoc>(query(colRef("jobs"), where("Status", "==", "Unassigned"), orderBy("Requested_Timeline", "asc")), "unassigned");
  const clients = useCollection<ClientDoc>(colRef("clients"), "clients");
  const availability = useAvailability(crew, date);
  const scheduled = dayJobs.data.filter((j) => j.Status !== "Unassigned" && j.Assigned_Crew?.length);

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }));

  async function onDragEnd(e: DragEndEvent) {
    setDragging(null);
    const { active, over } = e;
    if (!over) return;
    const job = active.data.current?.job as JobDoc;
    const fromUid = active.data.current?.fromUid as string | null;
    const toUid = over.data.current?.uid as string;
    const translated = active.rect.current.translated;
    if (!job || !toUid || !translated) return;

    const duration = Math.round((job.Estimated_Duration_Hours || 1) * 60);
    let start = DAY_START + Math.round((translated.top - over.rect.top) / SLOT_PX) * SLOT_MIN;
    start = Math.max(DAY_START, Math.min(DAY_END - duration, start));
    const end = start + duration;

    if (!fitsAvailability(availability[toUid], start, end)) {
      const who = crew.find((c) => c.id === toUid)?.Full_Name ?? "Crew member";
      toast(`${who} is not available for that time block`);
      return;
    }
    const others = scheduled.filter((j) => j.id !== job.id && j.Assigned_Crew.some((r) => r.id === toUid));
    if (others.some((o) => start < jobEndMin(o) && end > jobStartMin(o))) toast("Heads up: overlaps another job for this crew member");

    const crewIds = new Set((job.Assigned_Crew ?? []).map((r) => r.id));
    if (fromUid) crewIds.delete(fromUid);
    crewIds.add(toUid);
    const { year, month, day } = parseDateKey(date);
    const startAt = wallTimeToDate(year, month, day, Math.floor(start / 60), start % 60);
    try {
      await updateDoc(docRef("jobs", job.id), {
        Assigned_Crew: [...crewIds].map(userRef),
        Scheduled_Date: date,
        Arrival_Window_Start: ts(startAt),
        Arrival_Window_End: ts(new Date(startAt.getTime() + 60 * 60 * 1000)),
        Status: job.Status === "Unassigned" ? "Scheduled" : job.Status,
      });
    } catch (err) {
      toast(errorMessage(err));
    }
  }

  async function onResize(job: JobDoc, hours: number) {
    const end = jobStartMin(job) + hours * 60;
    const blocked = job.Assigned_Crew.find((r) => !fitsAvailability(availability[r.id], jobStartMin(job), end));
    if (blocked) return toast("That duration runs into unavailable time");
    await updateDoc(docRef("jobs", job.id), { Estimated_Duration_Hours: hours });
  }

  return (
    <DndContext sensors={sensors} onDragStart={(e: DragStartEvent) => setDragging(e.active.data.current?.job ?? null)} onDragEnd={onDragEnd} onDragCancel={() => setDragging(null)}>
      <div className="flex flex-wrap items-center gap-2 border-b bg-white px-4 py-2">
        <Search clients={clients.data} jobs={[...dayJobs.data, ...unassigned.data]} onOpen={setOpenJob} />
        <div className="ml-auto flex items-center gap-1">
          <button className="btn-secondary px-2" onClick={() => setDate(addDays(date, -1))} aria-label="Previous day">‹</button>
          <button className="btn-secondary" onClick={() => setDate(toDateKey(new Date()))}>Today</button>
          <button className="btn-secondary px-2" onClick={() => setDate(addDays(date, 1))} aria-label="Next day">›</button>
          <input className="input w-40" type="date" value={date} onChange={(e) => e.target.value && setDate(e.target.value)} aria-label="Pick date" />
          <span className="ml-2 hidden text-sm font-medium lg:inline">{formatDate(new Date(date + "T12:00:00"))}</span>
        </div>
        <div className="flex gap-1">
          <button className="btn-secondary" onClick={() => setModal("client")}>+ Client</button>
          <button className="btn-primary" onClick={() => setModal("job")}>+ Job</button>
        </div>
      </div>

      <div className="flex gap-3 p-3">
        <div className="min-w-0 flex-1">
          <Timeline crew={crew} jobs={scheduled} availability={availability} onOpen={setOpenJob} onResize={onResize} />
        </div>
        <UnassignedDrawer jobs={unassigned.data} open={drawer} onToggle={() => setDrawer(!drawer)} onOpen={setOpenJob} />
      </div>

      <DragOverlay dropAnimation={null}>
        {dragging && (
          <div className="w-48 rounded-md border border-brand-500 bg-white p-2 text-xs shadow-lg">
            <div className="font-semibold">{dragging.Client_Name || "Job"}</div>
            <div className="text-slate-500">{dragging.Service_Type} · {dragging.Estimated_Duration_Hours}h</div>
          </div>
        )}
      </DragOverlay>

      {openJob && <JobPanel jobId={openJob} crew={crew} onClose={() => setOpenJob(null)} />}
      <Modal open={modal === "client"} onClose={() => setModal(null)} title="New client">
        <ClientForm onSaved={() => { setModal(null); toast("Client created"); }} />
      </Modal>
      <Modal open={modal === "job"} onClose={() => setModal(null)} title="New job" wide>
        <JobForm clients={clients.data} onSaved={(id) => { setModal(null); setOpenJob(id); toast("Job created in Unassigned"); }} />
      </Modal>
    </DndContext>
  );
}

export default function BoardPage() {
  return (
    <Suspense>
      <Board />
    </Suspense>
  );
}
