import { useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { CameraCapture } from "./CameraCapture";
import type { ShopPhotoSlot } from "../lib/shopPhotos";

const SLOTS: Array<[ShopPhotoSlot, string]> = [
  [1, "Main photo"],
  [2, "Second photo"],
];

/** Two photo boxes: tap an empty one for the camera (gallery is inside it). */
export function PhotoPair({
  urls,
  busy = null,
  disabled,
  onPick,
  onRemove,
}: {
  urls: Array<string | null | undefined>;
  busy?: ShopPhotoSlot | null;
  disabled?: boolean;
  onPick: (slot: ShopPhotoSlot, file: File) => void;
  onRemove: (slot: ShopPhotoSlot) => void;
}) {
  const [camera, setCamera] = useState<ShopPhotoSlot | null>(null);
  return (
    <div className="grid max-w-[340px] grid-cols-2 gap-2.5">
      {SLOTS.map(([slot, label]) => {
        const url = urls[slot - 1];
        return (
          <div key={slot} className="relative">
            <button
              type="button"
              disabled={disabled || busy !== null}
              onClick={() => setCamera(slot)}
              aria-label={url ? `Change ${label.toLowerCase()}` : `Add ${label.toLowerCase()}`}
              className="grid aspect-[4/5] w-full place-items-center overflow-hidden rounded-2xl border-[1.5px] border-dashed border-ink-100 bg-ink-50 text-ink-500 transition hover:border-tide-400 hover:text-tide-600 disabled:opacity-60"
            >
              {busy === slot ? (
                <Loader2 className="h-6 w-6 animate-spin" />
              ) : url ? (
                <img src={url} alt={label} className="h-full w-full object-cover" />
              ) : (
                <span className="grid justify-items-center gap-1.5 text-[13px] font-semibold">
                  <Camera className="h-6 w-6" />
                  {label}
                </span>
              )}
            </button>
            {url && busy !== slot ? (
              <button
                type="button"
                disabled={disabled || busy !== null}
                onClick={() => onRemove(slot)}
                aria-label={`Remove ${label.toLowerCase()}`}
                className="absolute right-1.5 top-1.5 grid h-9 w-9 place-items-center rounded-full bg-black/60 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            ) : null}
          </div>
        );
      })}
      {camera ? (
        <CameraCapture
          title={SLOTS[camera - 1][1]}
          onClose={() => setCamera(null)}
          onCapture={(file) => {
            setCamera(null);
            onPick(camera, file);
          }}
        />
      ) : null}
    </div>
  );
}
