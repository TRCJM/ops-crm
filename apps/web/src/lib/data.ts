"use client";
import { collection, doc, Timestamp } from "firebase/firestore";
import { COLLECTIONS, type Ts } from "@ops/shared";
import { db } from "./firebase";

type Name = keyof typeof COLLECTIONS;
export const colRef = (name: Name) => collection(db, COLLECTIONS[name]);
export const docRef = (name: Name, id: string) => doc(db, COLLECTIONS[name], id);
export const userRef = (uid: string) => doc(db, COLLECTIONS.users, uid);

export const toDate = (t: Ts | null | undefined): Date | null => (t ? t.toDate() : null);
export const ts = (d: Date) => Timestamp.fromDate(d);

export function errorMessage(e: unknown): string {
  if (e && typeof e === "object" && "message" in e) return String((e as { message: string }).message).replace(/^Firebase: /, "");
  return String(e);
}
