import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { enquiryLink, enquiryLinkForAll, fetchPhone, type ShopInfo, type ShopPhone } from "./data";
import { useOverlay } from "./overlay";
import { Mark } from "./parts";
import { PhoneCard, type Open } from "./PhoneCard";
import { SAVED } from "./route";
import { replaceSaved, useSaved } from "./saved";

/** The phones this visitor marked with a heart. */
export function SavedPage({
  phones,
  shop,
  onOpen,
  onClose,
}: {
  phones: ShopPhone[];
  shop: ShopInfo;
  onOpen: Open;
  onClose: () => void;
}) {
  const page = useRef<HTMLDivElement>(null);
  const ids = useSaved();
  const listed = useMemo(() => new Map(phones.map((phone) => [phone.id, phone])), [phones]);
  /** Favourites that left the list; null when nothing is known about one. */
  const [gone, setGone] = useState<Record<string, ShopPhone | null>>({});

  useOverlay(page, SAVED, onClose, `Your favourites · ${shop.name}`);

  useEffect(() => {
    for (const id of ids) {
      if (listed.has(id) || id in gone) continue;
      fetchPhone(id)
        .then(({ phone, sold }) =>
          sold ? setGone((known) => ({ ...known, [id]: phone })) : replaceSaved(id, phone.id),
        )
        .catch(() => setGone((known) => ({ ...known, [id]: null })));
    }
  }, [ids, listed, gone]);

  const here = ids.flatMap((id) => listed.get(id) ?? []);
  const sold = ids.flatMap((id) => (listed.has(id) ? [] : gone[id] ?? []));

  return (
    <div className="sx-detail sx-saved" ref={page} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Your favourites">
      <button type="button" className="sx-round sx-glass sx-back" onClick={onClose} aria-label="Back to all phones">
        <ArrowLeft size={21} />
      </button>
      {here.length || sold.length ? (
        <>
          <h1>Your favourites</h1>
          <ul className="sx-grid">
            {here.map((phone, i) => (
              <PhoneCard key={phone.id} phone={phone} shop={shop} order={i} onOpen={onOpen} />
            ))}
            {sold.map((phone, i) => (
              <PhoneCard key={phone.id} phone={phone} shop={shop} order={here.length + i} sold onOpen={onOpen} />
            ))}
          </ul>
          {here.length ? (
            <div className="sx-buybar">
              <a
                className="sx-enquire"
                href={here.length === 1 ? enquiryLink(shop, here[0]) : enquiryLinkForAll(shop, here)}
                target="_blank"
                rel="noreferrer"
              >
                <Mark name="WhatsApp" size={23} />
                {here.length === 1 ? "Send enquiry" : `Send enquiry for all ${here.length}`}
              </a>
            </div>
          ) : null}
        </>
      ) : (
        <div className="sx-gone">
          <h1>No favourites yet.</h1>
          <p>Tap the heart on a phone you like. It stays here, on this device.</p>
          <button type="button" className="sx-cta" onClick={onClose}>
            See all phones
          </button>
        </div>
      )}
    </div>
  );
}
