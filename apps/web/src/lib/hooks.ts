"use client";
import { useEffect, useState } from "react";
import { onSnapshot, type DocumentReference, type Query } from "firebase/firestore";

export type WithId<T> = T & { id: string };

/** Live query. Pass null to skip. `key` must change when the query changes. */
export function useCollection<T>(q: Query | null, key: string): { data: WithId<T>[]; loading: boolean; error: Error | null } {
  const [state, setState] = useState<{ data: WithId<T>[]; loading: boolean; error: Error | null }>({ data: [], loading: !!q, error: null });
  useEffect(() => {
    if (!q) {
      setState({ data: [], loading: false, error: null });
      return;
    }
    setState((s) => ({ ...s, loading: true }));
    return onSnapshot(
      q,
      (snap) => setState({ data: snap.docs.map((d) => ({ id: d.id, ...(d.data() as T) })), loading: false, error: null }),
      (error) => {
        console.error(key, error);
        setState({ data: [], loading: false, error });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}

export function useDocument<T>(ref: DocumentReference | null, key: string): { data: WithId<T> | null; loading: boolean } {
  const [state, setState] = useState<{ data: WithId<T> | null; loading: boolean }>({ data: null, loading: !!ref });
  useEffect(() => {
    if (!ref) {
      setState({ data: null, loading: false });
      return;
    }
    return onSnapshot(
      ref,
      (snap) => setState({ data: snap.exists() ? ({ id: snap.id, ...(snap.data() as T) } as WithId<T>) : null, loading: false }),
      (e) => {
        console.error(key, e);
        setState({ data: null, loading: false });
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state;
}
