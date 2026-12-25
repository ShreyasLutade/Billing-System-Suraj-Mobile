import { useSyncExternalStore } from "react";

/** Favourites: phone ids, newest first, kept only in this browser. */
const KEY = "suraj_favourites";

function read(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : [];
  } catch {
    return [];
  }
}

let ids = read();
const listeners = new Set<() => void>();

function publish(next: string[]) {
  ids = next;
  listeners.forEach((listener) => listener());
}

function save(next: string[]) {
  publish(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // Private mode or full storage: they last until the page is closed.
  }
}

// Another tab changed them.
window.addEventListener("storage", (event) => {
  if (event.key === KEY || event.key === null) publish(read());
});

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const useSaved = () => useSyncExternalStore(subscribe, () => ids);
export const useIsSaved = (id: string) => useSyncExternalStore(subscribe, () => ids.includes(id));

export const toggleSaved = (id: string) =>
  save(ids.includes(id) ? ids.filter((other) => other !== id) : [id, ...ids]);

/** The same new model is now listed under another unit's id. */
export const replaceSaved = (from: string, to: string) =>
  save([...new Set(ids.map((id) => (id === from ? to : id)))]);
