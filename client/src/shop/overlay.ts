import { useEffect, type RefObject } from "react";

/** A page over the list: starts at the top, takes focus, Escape closes it. */
export function useOverlay(page: RefObject<HTMLElement>, id: string, onClose: () => void, title?: string) {
  useEffect(() => {
    page.current?.scrollTo(0, 0);
    page.current?.focus({ preventScroll: true });
  }, [page, id]);

  useEffect(() => {
    if (!title) return;
    const before = document.title;
    document.title = title;
    return () => {
      document.title = before;
    };
  }, [title]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    document.documentElement.classList.add("sx-locked");
    return () => {
      window.removeEventListener("keydown", onKey);
      document.documentElement.classList.remove("sx-locked");
    };
  }, [onClose]);
}
