"use client";
import { useState } from "react";
import { addDoc, deleteDoc, orderBy, query, updateDoc } from "firebase/firestore";
import { SERVICE_TYPES, type ChecklistTemplate, type ServiceType } from "@ops/shared";
import { colRef, docRef, errorMessage } from "@/lib/data";
import { useCollection } from "@/lib/hooks";
import type { TemplateDoc } from "@/lib/types-web";
import { Empty, ErrorText, toast } from "@/components/ui";

const blank = (): ChecklistTemplate => ({ Template_Name: "", Service_Type: "Moving", Sections: [{ sectionTitle: "", items: [{ label: "", requiresPhoto: false }] }] });

function Editor({ initial, id, onDone }: { initial: ChecklistTemplate; id?: string; onDone: () => void }) {
  const [t, setT] = useState<ChecklistTemplate>(structuredClone(initial));
  const [err, setErr] = useState("");
  const sec = (i: number, patch: Partial<ChecklistTemplate["Sections"][number]>) => setT({ ...t, Sections: t.Sections.map((s, j) => (j === i ? { ...s, ...patch } : s)) });

  async function save() {
    const clean: ChecklistTemplate = {
      ...t,
      Sections: t.Sections.filter((s) => s.sectionTitle.trim()).map((s) => ({ ...s, items: s.items.filter((i) => i.label.trim()) })),
    };
    if (!clean.Template_Name.trim()) return setErr("Name required");
    try {
      if (id) await updateDoc(docRef("checklistTemplates", id), { ...clean });
      else await addDoc(colRef("checklistTemplates"), clean);
      toast("Template saved");
      onDone();
    } catch (e) {
      setErr(errorMessage(e));
    }
  }

  return (
    <div className="card space-y-3 p-4">
      <div className="flex gap-2">
        <input className="input" placeholder="Template name" value={t.Template_Name} onChange={(e) => setT({ ...t, Template_Name: e.target.value })} />
        <select className="input w-56" value={t.Service_Type} onChange={(e) => setT({ ...t, Service_Type: e.target.value as ServiceType })}>
          {SERVICE_TYPES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {t.Sections.map((s, i) => (
        <div key={i} className="rounded-md border p-3">
          <div className="mb-2 flex gap-2">
            <input className="input font-medium" placeholder="Section title (e.g. Kitchen, Loading)" value={s.sectionTitle} onChange={(e) => sec(i, { sectionTitle: e.target.value })} />
            <button className="btn-ghost text-red-600" onClick={() => setT({ ...t, Sections: t.Sections.filter((_, j) => j !== i) })}>Remove</button>
          </div>
          {s.items.map((it, k) => (
            <div key={k} className="mb-1 flex items-center gap-2">
              <input className="input py-1" placeholder="Task" value={it.label} onChange={(e) => sec(i, { items: s.items.map((x, m) => (m === k ? { ...x, label: e.target.value } : x)) })} />
              <label className="flex shrink-0 items-center gap-1 text-xs"><input type="checkbox" checked={it.requiresPhoto} onChange={(e) => sec(i, { items: s.items.map((x, m) => (m === k ? { ...x, requiresPhoto: e.target.checked } : x)) })} /> 📷 photo</label>
              <button className="px-1 text-slate-400 hover:text-red-600" onClick={() => sec(i, { items: s.items.filter((_, m) => m !== k) })}>✕</button>
            </div>
          ))}
          <button className="btn-ghost py-1 text-xs" onClick={() => sec(i, { items: [...s.items, { label: "", requiresPhoto: false }] })}>+ Task</button>
        </div>
      ))}
      <button className="btn-secondary" onClick={() => setT({ ...t, Sections: [...t.Sections, { sectionTitle: "", items: [{ label: "", requiresPhoto: false }] }] })}>+ Section</button>
      <ErrorText>{err}</ErrorText>
      <div className="flex justify-end gap-2">
        <button className="btn-ghost" onClick={onDone}>Cancel</button>
        <button className="btn-primary" onClick={save}>Save template</button>
      </div>
    </div>
  );
}

export default function TemplatesPage() {
  const templates = useCollection<TemplateDoc>(query(colRef("checklistTemplates"), orderBy("Template_Name")), "templates");
  const [editing, setEditing] = useState<{ id?: string; t: ChecklistTemplate } | null>(null);

  return (
    <main className="mx-auto max-w-3xl space-y-4 p-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold">Checklist templates</h1>
        {!editing && <button className="btn-primary" onClick={() => setEditing({ t: blank() })}>+ New template</button>}
      </div>
      {editing && <Editor initial={editing.t} id={editing.id} onDone={() => setEditing(null)} />}
      <div className="card divide-y">
        {templates.data.map((t) => (
          <div key={t.id} className="flex items-center justify-between p-3 text-sm">
            <div>
              <div className="font-medium">{t.Template_Name}</div>
              <div className="text-xs text-slate-500">{t.Service_Type} · {t.Sections.length} sections · {t.Sections.reduce((n, s) => n + s.items.length, 0)} tasks</div>
            </div>
            <div className="flex gap-2">
              <button className="btn-secondary py-1" onClick={() => setEditing({ id: t.id, t })}>Edit</button>
              <button className="btn-ghost py-1 text-red-600" onClick={async () => { if (confirm("Delete template?")) await deleteDoc(docRef("checklistTemplates", t.id)); }}>Delete</button>
            </div>
          </div>
        ))}
        {!templates.loading && !templates.data.length && <Empty>No templates yet.</Empty>}
      </div>
    </main>
  );
}
