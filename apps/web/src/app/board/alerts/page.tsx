"use client";
import Link from "next/link";
import { limit, orderBy, query, updateDoc } from "firebase/firestore";
import { formatDate, formatTime, type DispatchAlert } from "@ops/shared";
import { colRef, docRef } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import { Empty } from "@/components/ui";

const TYPE_CLS: Record<string, string> = {
  AT_RISK: "bg-red-100 text-red-700",
  LEAD_HANDOFF: "bg-sky-100 text-sky-800",
  SERVICE_REQUEST: "bg-violet-100 text-violet-800",
  QBO_ERROR: "bg-amber-100 text-amber-800",
};

export default function AlertsPage() {
  const alerts = useCollection<DispatchAlert>(query(colRef("alerts"), orderBy("Created_At", "desc"), limit(100)), "alerts-all");
  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="mb-3 text-lg font-semibold">Dispatch alerts</h1>
      <div className="card divide-y">
        {alerts.data.map((a) => (
          <div key={a.id} className={`flex items-start gap-3 p-3 ${a.Read ? "opacity-60" : ""}`}>
            <span className={`badge shrink-0 ${TYPE_CLS[a.Type]}`}>{a.Type.replace("_", " ")}</span>
            <div className="flex-1 text-sm">
              <div>{a.Message}</div>
              <div className="text-xs text-slate-500">{a.Created_At && `${formatDate(a.Created_At.toDate())} ${formatTime(a.Created_At.toDate())}`}</div>
              <div className="mt-1 flex gap-3 text-xs">
                {a.Job_ID && <Link className="text-brand-600 hover:underline" href={`/board?job=${a.Job_ID.id}`}>Open job</Link>}
                {a.Thread_ID && <Link className="text-brand-600 hover:underline" href={`/board/inbox?thread=${a.Thread_ID}`}>Open conversation</Link>}
              </div>
            </div>
            {!a.Read && <button className="btn-ghost py-1 text-xs" onClick={() => updateDoc(docRef("alerts", a.id), { Read: true })}>Mark read</button>}
          </div>
        ))}
        {!alerts.loading && !alerts.data.length && <Empty>No alerts.</Empty>}
      </div>
    </main>
  );
}
