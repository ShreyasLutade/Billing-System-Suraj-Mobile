let watcher: IntersectionObserver | null = null;

/** Ref for things that rise into place: sets data-in when first on screen. */
export function reveal(element: HTMLElement | null) {
  if (!element) return;
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        (entry.target as HTMLElement).dataset.in = "";
        watcher?.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -5% 0px" },
  );
  watcher.observe(element);
}
