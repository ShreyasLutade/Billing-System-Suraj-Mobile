import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** /shop/<id> → id, /shop → null. */
function idFromPath() {
  return /^\/shop\/([a-z0-9]+)/i.exec(window.location.pathname)?.[1] ?? null;
}

export const MEDIA_NAME = "phone-media";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/**
 * Which phone is open, kept in the URL. The tapped picture grows into the
 * phone's page (View Transitions); browsers without that just switch.
 */
export function useOpenPhone() {
  const [openId, setOpenId] = useState(idFromPath);
  const pushed = useRef(false);
  const animateNext = useRef(false);
  const shown = useRef(openId);

  const show = useCallback((id: string | null, picture?: HTMLElement | null) => {
    const doc = document as ViewTransitionDocument;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const last = shown.current;
    shown.current = id;
    if (!doc.startViewTransition || calm) {
      setOpenId(id);
      return;
    }
    if (picture) picture.style.viewTransitionName = MEDIA_NAME;
    let card: HTMLElement | null = null;
    const transition = doc.startViewTransition(() => {
      if (picture) picture.style.viewTransitionName = "";
      flushSync(() => setOpenId(id));
      // Going back: the picture shrinks into its card, if that is on screen.
      if (!id && last) card = document.querySelector<HTMLElement>(`[data-picture="${last}"]`);
      if (card) card.style.viewTransitionName = MEDIA_NAME;
    });
    void transition.finished
      .catch(() => undefined)
      .then(() => card && (card.style.viewTransitionName = ""));
  }, []);

  useEffect(() => {
    const onPop = () => {
      // A swipe back is already animated by the phone; the back button is not.
      if (animateNext.current) show(idFromPath());
      else {
        shown.current = idFromPath();
        setOpenId(shown.current);
      }
      animateNext.current = false;
      if (!idFromPath()) pushed.current = false;
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);

  const open = useCallback(
    (id: string, picture?: HTMLElement | null) => {
      // Phone → similar phone replaces, so Back always returns to the list.
      if (idFromPath()) window.history.replaceState(null, "", `/shop/${id}`);
      else {
        window.history.pushState(null, "", `/shop/${id}`);
        pushed.current = true;
      }
      show(id, picture);
    },
    [show],
  );

  const close = useCallback(() => {
    if (pushed.current) {
      animateNext.current = true;
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", "/shop");
    show(null);
  }, [show]);

  return { openId, open, close };
}
