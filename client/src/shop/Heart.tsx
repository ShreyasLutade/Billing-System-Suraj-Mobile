import { useState } from "react";
import type { ShopPhone } from "./data";
import { toggleSaved, useIsSaved, useSaved } from "./saved";

function HeartShape() {
  return (
    <svg viewBox="0 0 24 24" width={20} height={20} aria-hidden>
      <path
        d="M12 20.4 4.3 12.9a5 5 0 0 1 0-7.1 5 5 0 0 1 7 0l.7.7.7-.7a5 5 0 0 1 7 0 5 5 0 0 1 0 7.1z"
        stroke="currentColor"
        strokeWidth="1.9"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Adds a phone to the favourites, or takes it out. */
export function Heart({ phone }: { phone: ShopPhone }) {
  const saved = useIsSaved(phone.id);
  // The burst belongs to the tap, not to a page that opens with it saved.
  const [tapped, setTapped] = useState(false);
  return (
    <button
      type="button"
      className="sx-heart"
      aria-pressed={saved}
      aria-label={`Favourite ${phone.name}`}
      data-burst={(tapped && saved) || undefined}
      onClick={() => {
        setTapped(true);
        toggleSaved(phone.id);
      }}
    >
      <span>
        <HeartShape />
      </span>
    </button>
  );
}

/** Opens the favourites; the number jumps when one is added. */
export function SavedButton({ className, onOpen }: { className: string; onOpen: () => void }) {
  const count = useSaved().length;
  return (
    <button
      type="button"
      className={`sx-saved-button ${className}`}
      data-any={count > 0 || undefined}
      onClick={onOpen}
      aria-label={count ? `Your favourites, ${count}` : "Your favourites"}
    >
      <HeartShape />
      {count ? <b key={count}>{count}</b> : null}
    </button>
  );
}
