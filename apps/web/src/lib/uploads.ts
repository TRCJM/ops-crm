"use client";
import { arrayUnion, getDoc, updateDoc } from "firebase/firestore";
import { getDownloadURL, ref, uploadBytes } from "firebase/storage";
import type { ChecklistItem } from "@ops/shared";
import { storage } from "./firebase";
import { docRef } from "./data";

/** Downscales an image to max 1600px JPEG to keep uploads fast on cellular. */
export async function compressImage(file: Blob, max = 1600, quality = 0.8): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bmp.width * scale);
    canvas.height = Math.round(bmp.height * scale);
    canvas.getContext("2d")!.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    return await new Promise((res) => canvas.toBlob((b) => res(b ?? file), "image/jpeg", quality));
  } catch {
    return file;
  }
}

export async function uploadImage(path: string, blob: Blob): Promise<string> {
  const r = ref(storage, path);
  await uploadBytes(r, blob, { contentType: blob.type || "image/jpeg" });
  return getDownloadURL(r);
}

// ---- Offline queue (IndexedDB) for job photos taken without signal ----

interface Pending {
  id: string;
  jobId: string;
  itemId: string | null;
  blob: Blob;
  createdAt: number;
}

const DB = "ops-crew";
const STORE = "pendingPhotos";

function idb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id" });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await idb();
  return new Promise((resolve, reject) => {
    const r = fn(db.transaction(STORE, mode).objectStore(STORE));
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
}

export const pendingPhotos = {
  add: (p: Pending) => tx("readwrite", (s) => s.put(p)),
  all: () => tx<Pending[]>("readonly", (s) => s.getAll() as IDBRequest<Pending[]>),
  remove: (id: string) => tx("readwrite", (s) => s.delete(id)),
};

/** Uploads a job photo and attaches it to the job (or a checklist item). Queues it when offline. */
export async function addJobPhoto(jobId: string, file: Blob, itemId: string | null = null): Promise<"uploaded" | "queued"> {
  const blob = await compressImage(file);
  const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  try {
    if (!navigator.onLine) throw new Error("offline");
    await attach(jobId, itemId, await uploadImage(`jobs/${jobId}/photos/${id}.jpg`, blob));
    return "uploaded";
  } catch {
    await pendingPhotos.add({ id, jobId, itemId, blob, createdAt: Date.now() });
    return "queued";
  }
}

async function attach(jobId: string, itemId: string | null, url: string) {
  const jref = docRef("jobs", jobId);
  if (!itemId) {
    await updateDoc(jref, { Completion_Photos: arrayUnion(url) });
    return;
  }
  const snap = await getDoc(jref);
  const list = (snap.data()?.Checklist ?? []) as ChecklistItem[];
  await updateDoc(jref, {
    Checklist: list.map((i) => (i.id === itemId ? { ...i, photo_url: url } : i)),
    Completion_Photos: arrayUnion(url),
  });
}

/** Retries queued uploads; returns how many remain. */
export async function flushPendingPhotos(): Promise<number> {
  if (typeof indexedDB === "undefined" || !navigator.onLine) return (await pendingPhotos.all().catch(() => [])).length;
  const items = await pendingPhotos.all();
  for (const p of items) {
    try {
      await attach(p.jobId, p.itemId, await uploadImage(`jobs/${p.jobId}/photos/${p.id}.jpg`, p.blob));
      await pendingPhotos.remove(p.id);
    } catch (e) {
      console.warn("retry later", e);
    }
  }
  return (await pendingPhotos.all()).length;
}
