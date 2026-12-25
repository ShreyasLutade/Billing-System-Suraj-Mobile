import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** The favourites page, in place of a phone id. */
export const SAVED = "saved";

/** /shop/<id> → id, /shop → null. */
function idFromPath() {
  return /^\/shop\/([a-z0-9]+)/i.exec(window.location.pathname)?.[1] ?? null;
}

export const MEDIA_NAME = "phone-media";

type ViewTransitionDocument = Document & {
  startViewTransition?: (update: () => void) => { finished: Promise<void> };
};

/** How many pages this visit has opened on top of the list. */
const depth = () => Number((window.history.state as { depth?: number } | null)?.depth ?? 0);

/** The card a closing picture shrinks back into: on the favourites page if that is open. */
const cardPicture = (id: string) =>
  document.querySelector<HTMLElement>(`.sx-saved [data-picture="${id}"]`) ??
  document.querySelector<HTMLElement>(`[data-picture="${id}"]`);

/**
 * Which phone (or the favourites) is open, kept in the URL. The tapped picture grows into the
 * phone's page (View Transitions); browsers without that just switch.
 */
export function useOpenPhone() {
  const [openId, setOpenId] = useState(idFromPath);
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
      if ((!id || id === SAVED) && last && last !== SAVED) card = cardPicture(last);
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
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [show]);

  const open = useCallback(
    (id: string, picture?: HTMLElement | null) => {
      // Phone → similar phone replaces, so Back always returns to the list.
      const now = idFromPath();
      if (now && now !== SAVED) window.history.replaceState({ depth: depth() }, "", `/shop/${id}`);
      else window.history.pushState({ depth: depth() + 1 }, "", `/shop/${id}`);
      show(id, picture);
    },
    [show],
  );

  const close = useCallback(() => {
    if (depth() > 0) {
      animateNext.current = true;
      window.history.back();
      return;
    }
    window.history.replaceState(null, "", "/shop");
    show(null);
  }, [show]);

  return { openId, open, close };
}
