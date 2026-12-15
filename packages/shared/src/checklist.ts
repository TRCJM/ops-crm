import type { ChecklistItem, ChecklistTemplate } from "./types";

export function checklistFromTemplate(t: Pick<ChecklistTemplate, "Sections">): ChecklistItem[] {
  const out: ChecklistItem[] = [];
  t.Sections.forEach((s, si) =>
    s.items.forEach((it, ii) =>
      out.push({
        id: `s${si}i${ii}`,
        section: s.sectionTitle,
        text: it.label,
        completed: false,
        requires_photo: !!it.requiresPhoto,
        photo_url: null,
      }),
    ),
  );
  return out;
}

export function groupBySection(items: ChecklistItem[]): { section: string; items: ChecklistItem[] }[] {
  const map = new Map<string, ChecklistItem[]>();
  for (const it of items) {
    const key = it.section || "Tasks";
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(it);
  }
  return [...map.entries()].map(([section, items]) => ({ section, items }));
}

export const MIN_DETAILED_PHOTOS = 4;
export const MIN_COMPLETION_PHOTOS = 1;

/** Returns human-readable reasons the job can't be completed yet (empty = OK). */
export function completionBlockers(job: {
  Checklist: ChecklistItem[];
  Completion_Photos: string[];
  Requires_Detailed_Photos: boolean;
  GPS_Arrival_Stamp: unknown;
}): string[] {
  const reasons: string[] = [];
  if (!job.GPS_Arrival_Stamp) reasons.push("Arrival has not been recorded.");
  const open = job.Checklist.filter((i) => !i.completed);
  if (open.length) reasons.push(`${open.length} checklist item(s) not completed.`);
  const missingPhotos = job.Checklist.filter((i) => i.requires_photo && !i.photo_url);
  if (missingPhotos.length) reasons.push(`${missingPhotos.length} checklist item(s) need a photo.`);
  const min = job.Requires_Detailed_Photos ? MIN_DETAILED_PHOTOS : MIN_COMPLETION_PHOTOS;
  if (job.Completion_Photos.length < min) reasons.push(`At least ${min} completion photo(s) required.`);
  return reasons;
}

export const DEFAULT_INSPECTION_ITEMS = [
  "Tires & tread",
  "Brakes",
  "Headlights / brake lights / signals",
  "Mirrors & windshield",
  "Fluid levels (oil, coolant)",
  "Liftgate / ramp",
  "Straps, dollies & blankets secured",
  "Fire extinguisher & first-aid kit",
];
