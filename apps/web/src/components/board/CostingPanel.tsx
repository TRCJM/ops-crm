"use client";
import { useEffect, useMemo, useState } from "react";
import { query, setDoc, where } from "firebase/firestore";
import { formatMoney, profit } from "@ops/shared";
import { colRef, docRef, errorMessage } from "@/lib/data";
import { useCollection, useDocument } from "@/lib/hooks";
import type { CostingDoc, FinancialDoc, JobDoc } from "@/lib/types-web";
import { toast } from "../ui";

/** Real-time job costing: Net Profit = Revenue − (Labor + Materials + Mileage + Overhead). */
export function CostingPanel({ job }: { job: JobDoc }) {
  const costing = useDocument<CostingDoc>(docRef("jobCosting", job.id), `costing-${job.id}`);
  const fins = useCollection<FinancialDoc>(query(colRef("financials"), where("Job_ID", "==", docRef("jobs", job.id))), `fin-${job.id}`);
  const revenue = fins.data.reduce((s, f) => s + (Number(f.Total_Amount) || 0), 0);
  const c = costing.data;
  const [materials, setMaterials] = useState("");

  useEffect(() => {
    setMaterials(String(c?.Total_Materials_Cost ?? 0));
  }, [c?.Total_Materials_Cost]);

  const live = useMemo(
    () =>
      profit(revenue, {
        Total_Labor_Cost: c?.Total_Labor_Cost ?? 0,
        Total_Materials_Cost: Number(materials) || 0,
        Mileage_Cost: c?.Mileage_Cost ?? 0,
        Overhead_Cost: c?.Overhead_Cost ?? 0,
      }),
    [revenue, c, materials],
  );

  async function saveMaterials() {
    const v = Math.max(0, Number(materials) || 0);
    if (v === (c?.Total_Materials_Cost ?? 0)) return;
    try {
      await setDoc(docRef("jobCosting", job.id), { Total_Materials_Cost: v }, { merge: true });
      toast("Materials cost saved");
    } catch (e) {
      toast(errorMessage(e));
    }
  }

  const row = (label: string, value: number, hint?: string) => (
    <div className="flex items-center justify-between py-1.5 text-sm">
      <span className="text-slate-600">{label}{hint && <span className="ml-1 text-xs text-slate-400">{hint}</span>}</span>
      <span className="tabular-nums">{formatMoney(value)}</span>
    </div>
  );

  const positive = live.netProfit >= 0;
  return (
    <div className="space-y-3" data-testid="costing-panel">
      <div className={`rounded-lg p-4 ${positive ? "bg-emerald-50" : "bg-red-50"}`}>
        <div className="text-xs uppercase tracking-wide text-slate-500">Net profit</div>
        <div className={`text-3xl font-semibold tabular-nums ${positive ? "text-emerald-700" : "text-red-700"}`} data-testid="net-profit">
          {formatMoney(live.netProfit)}
        </div>
        <div className="text-sm text-slate-600" data-testid="margin">Margin: {live.marginPct === null ? "—" : `${live.marginPct.toFixed(1)}%`}</div>
      </div>
      <div className="divide-y">
        {row("Revenue", revenue, fins.data.length ? undefined : "(no invoice yet)")}
        {row("Labor", c?.Total_Labor_Cost ?? 0, c ? `${c.Labor_Hours ?? 0}h ${c.Labor_Is_Estimate ? "est." : "actual"}` : undefined)}
        <div className="flex items-center justify-between py-1.5 text-sm">
          <label htmlFor="materials" className="text-slate-600">Materials (lump sum)</label>
          <input
            id="materials"
            className="input w-28 py-1 text-right"
            type="number"
            min="0"
            step="0.01"
            value={materials}
            onChange={(e) => setMaterials(e.target.value)}
            onBlur={saveMaterials}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </div>
        {row("Mileage", c?.Mileage_Cost ?? 0, job.Service_Type === "Moving" ? `${c?.Calculated_Miles ?? 0} mi` : "n/a")}
        {row("Overhead", c?.Overhead_Cost ?? 0)}
        <div className="flex items-center justify-between py-1.5 text-sm font-medium">
          <span>Total cost</span>
          <span className="tabular-nums">{formatMoney(live.totalCost)}</span>
        </div>
      </div>
      {!c && <p className="text-xs text-slate-500">Costs are calculated by the server when the job is saved.</p>}
    </div>
  );
}
