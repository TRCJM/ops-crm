"use client";
import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { collection, limit, orderBy, query, updateDoc } from "firebase/firestore";
import { formatDate, formatTime, toE164, type SmsMessage, type SmsThread } from "@ops/shared";
import { db, call } from "@/lib/firebase";
import { colRef, docRef, errorMessage } from "@/lib/data";
import { useCollection, type WithId } from "@/lib/hooks";
import { Empty, ErrorText, Modal, toast } from "@/components/ui";

type Thread = WithId<SmsThread>;

const STAGE_LABEL: Record<string, string> = {
  AWAITING_QUOTE_NEED: "Bot: asking if quote",
  AWAITING_SERVICE_TYPE: "Bot: asking service",
  AWAITING_TIMELINE: "Bot: asking timeline",
  DISPATCH_HANDOFF: "Needs dispatch",
  REVIEW_RATING_PENDING: "Review: awaiting rating",
  REVIEW_FEEDBACK_PENDING: "Review: awaiting feedback",
  COMPLETED: "Done",
};

function Conversation({ thread }: { thread: Thread }) {
  const msgs = useCollection<SmsMessage>(query(collection(db, "SMS_Threads", thread.id, "Messages"), orderBy("Sent_At", "asc"), limit(300)), `msgs-${thread.id}`);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (thread.Unread_By_Dispatch) updateDoc(docRef("smsThreads", thread.id), { Unread_By_Dispatch: false }).catch(() => undefined);
  }, [thread.id, thread.Unread_By_Dispatch]);
  useEffect(() => {
    end.current?.scrollIntoView({ behavior: "smooth" });
  }, [msgs.data.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!body.trim()) return;
    setBusy(true);
    try {
      await call("sendSms")({ threadId: thread.id, body });
      setBody("");
    } catch (e) {
      toast(errorMessage(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div>
          <div className="font-semibold">{thread.Phone_Number}</div>
          <div className="text-xs text-slate-500">
            {STAGE_LABEL[thread.Qualification_Stage] ?? thread.Qualification_Stage}
            {thread.Collected_Info?.serviceType && ` · ${thread.Collected_Info.serviceType}`}
            {thread.Collected_Info?.timeline && ` · "${thread.Collected_Info.timeline}"`}
          </div>
        </div>
        <div className="flex gap-2">
          {thread.Job_ID && <Link className="btn-secondary py-1 text-xs" href={`/board?job=${thread.Job_ID.id}`}>Open job</Link>}
          {thread.Client_ID && <Link className="btn-secondary py-1 text-xs" href={`/board/clients?id=${thread.Client_ID.id}`}>Client</Link>}
          <button
            className={`btn py-1 text-xs ${thread.Live_Takeover ? "bg-brand-600 text-white" : "border border-slate-300"}`}
            onClick={() => updateDoc(docRef("smsThreads", thread.id), { Live_Takeover: !thread.Live_Takeover })}
            title="When on, the automated receptionist stays quiet"
          >
            {thread.Live_Takeover ? "Live takeover ON" : "Take over"}
          </button>
        </div>
      </div>
      <div className="flex-1 space-y-2 overflow-y-auto bg-slate-50 p-4">
        {msgs.data.map((m) => (
          <div key={m.id} className={`flex ${m.Direction === "outbound" ? "justify-end" : "justify-start"}`}>
            <div className={`max-w-[75%] rounded-2xl px-3 py-2 text-sm ${m.Direction === "outbound" ? (m.Automated ? "bg-slate-200" : "bg-brand-600 text-white") : "bg-white shadow-sm"}`}>
              <div className="whitespace-pre-wrap">{m.Body}</div>
              <div className={`mt-0.5 text-[10px] ${m.Direction === "outbound" && !m.Automated ? "text-brand-100" : "text-slate-400"}`}>
                {m.Automated && "🤖 "}{m.Sent_At ? `${formatDate(m.Sent_At.toDate())} ${formatTime(m.Sent_At.toDate())}` : "sending…"}
              </div>
            </div>
          </div>
        ))}
        <div ref={end} />
      </div>
      <form onSubmit={send} className="flex gap-2 border-t p-3">
        <input className="input" placeholder="Type a reply (takes over from the bot)…" value={body} onChange={(e) => setBody(e.target.value)} />
        <button className="btn-primary" disabled={busy}>Send</button>
      </form>
    </div>
  );
}

function NewThread({ onDone }: { onDone: (id: string) => void }) {
  const [phone, setPhone] = useState("");
  const [body, setBody] = useState("");
  const [err, setErr] = useState("");
  return (
    <form
      className="space-y-3"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          const r = await call<{ phone: string; body: string }, { threadId: string }>("startSmsThread")({ phone: toE164(phone), body });
          onDone(r.data.threadId);
        } catch (e) {
          setErr(errorMessage(e));
        }
      }}
    >
      <input className="input" placeholder="Phone number" required value={phone} onChange={(e) => setPhone(e.target.value)} />
      <textarea className="input" placeholder="Message" required value={body} onChange={(e) => setBody(e.target.value)} />
      <ErrorText>{err}</ErrorText>
      <button className="btn-primary">Send</button>
    </form>
  );
}

function Inbox() {
  const params = useSearchParams();
  const threads = useCollection<SmsThread>(query(colRef("smsThreads"), orderBy("Last_Message_At", "desc"), limit(200)), "threads");
  const [sel, setSel] = useState<string | null>(params.get("thread"));
  const [compose, setCompose] = useState(false);
  const thread = threads.data.find((t) => t.id === sel);

  return (
    <div className="flex h-[calc(100dvh-49px)]">
      <aside className="flex w-80 shrink-0 flex-col border-r bg-white">
        <div className="flex items-center justify-between border-b p-3">
          <h1 className="font-semibold">SMS Inbox</h1>
          <button className="btn-secondary py-1 text-xs" onClick={() => setCompose(true)}>+ New</button>
        </div>
        <div className="flex-1 overflow-y-auto">
          {threads.data.map((t) => (
            <button key={t.id} onClick={() => setSel(t.id)} className={`block w-full border-b px-3 py-2 text-left hover:bg-slate-50 ${sel === t.id ? "bg-brand-50" : ""}`}>
              <div className="flex items-center justify-between">
                <span className={`text-sm ${t.Unread_By_Dispatch ? "font-semibold" : ""}`}>{t.Phone_Number}</span>
                {t.Unread_By_Dispatch && <span className="h-2 w-2 rounded-full bg-brand-600" />}
              </div>
              <div className="truncate text-xs text-slate-500">{t.Last_Message_Preview}</div>
              <div className="mt-0.5 text-[10px] text-slate-400">{STAGE_LABEL[t.Qualification_Stage] ?? t.Qualification_Stage}</div>
            </button>
          ))}
          {!threads.loading && !threads.data.length && <Empty>No conversations yet.</Empty>}
        </div>
      </aside>
      <section className="flex-1 bg-white">{thread ? <Conversation thread={thread} /> : <Empty>Select a conversation</Empty>}</section>
      <Modal open={compose} onClose={() => setCompose(false)} title="New text message">
        <NewThread onDone={(id) => { setCompose(false); setSel(id); }} />
      </Modal>
    </div>
  );
}

export default function InboxPage() {
  return (
    <Suspense>
      <Inbox />
    </Suspense>
  );
}
