import { useId } from "react";
import { toneOf } from "./tone";

/**
 * A drawn phone in the item's real colour, used until its photo is added.
 * It is clearly a drawing, and always sits with "Photo coming soon".
 */
export function PhoneArt({ color, brand, className }: { color: string; brand: string; className?: string }) {
  const id = useId().replace(/[^\w-]/g, "");
  const tone = toneOf(color);
  const lens = (x: number, y: number, r: number) => (
    <g key={`${x}-${y}`}>
      <circle cx={x} cy={y} r={r + 2.4} fill={`url(#${id}m)`} />
      <circle cx={x} cy={y} r={r} fill="#071314" />
      <circle cx={x} cy={y} r={r * 0.55} fill={`url(#${id}l)`} />
      <circle cx={x - r * 0.32} cy={y - r * 0.36} r={r * 0.17} fill="#fff" opacity=".85" />
    </g>
  );
  const camera =
    brand === "Apple" ? (
      <>
        <rect x="16" y="16" width="50" height="50" rx="16" fill="#fff" opacity=".17" />
        <rect x="16.5" y="16.5" width="49" height="49" rx="15.5" fill="none" stroke="#fff" strokeOpacity=".4" />
        {lens(30, 30, 8.4)}
        {lens(30, 52, 8.4)}
        {lens(52, 41, 8.4)}
      </>
    ) : brand === "Samsung" || brand === "Nothing" ? (
      <>
        {lens(27, 30, 8.6)}
        {lens(27, 55, 8.6)}
        {lens(27, 79, 7)}
        <circle cx="48" cy="30" r="3.4" fill="#fff7da" />
      </>
    ) : (
      <>
        <circle cx="60" cy="50" r="35" fill="#071314" opacity=".28" />
        <circle cx="60" cy="50" r="34" fill="none" stroke="#fff" strokeOpacity=".42" strokeWidth="1.6" />
        {lens(47, 38, 8.2)}
        {lens(73, 38, 8.2)}
        {lens(47, 63, 8.2)}
        <circle cx="73" cy="63" r="4.6" fill="#fff7da" />
      </>
    );
  return (
    <svg viewBox="0 0 160 220" className={className} aria-hidden focusable="false">
      <defs>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity=".5" />
          <stop offset=".38" stopColor="#fff" stopOpacity=".04" />
          <stop offset="1" stopColor="#00171a" stopOpacity=".5" />
        </linearGradient>
        <linearGradient id={`${id}s`} x1="0" y1="0" x2="1" y2=".55">
          <stop offset=".3" stopColor="#7ff5dc" stopOpacity="0" />
          <stop offset=".46" stopColor="#7ff5dc" stopOpacity=".3" />
          <stop offset=".54" stopColor="#6f7bff" stopOpacity=".3" />
          <stop offset=".7" stopColor="#ffb27a" stopOpacity="0" />
        </linearGradient>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" />
          <stop offset="1" stopColor="#6d7b7d" />
        </linearGradient>
        <radialGradient id={`${id}l`} cx=".35" cy=".3" r=".9">
          <stop offset="0" stopColor="#48c9c0" />
          <stop offset=".5" stopColor="#2430a8" />
          <stop offset="1" stopColor="#071314" />
        </radialGradient>
        <filter id={`${id}f`} x="-40%" y="-20%" width="180%" height="150%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>
      <g transform="rotate(9 80 110)">
        <rect x="30" y="26" width="100" height="184" rx="19" fill="#00262b" opacity=".34" filter={`url(#${id}f)`} />
        <g transform="translate(26 12)">
          <rect x="-2.4" y="-2.4" width="112.8" height="200.8" rx="21.4" fill={`url(#${id}m)`} />
          <rect width="108" height="196" rx="19" fill={tone} />
          <rect width="108" height="196" rx="19" fill={`url(#${id}b)`} />
          <rect width="108" height="196" rx="19" fill={`url(#${id}s)`} />
          {camera}
        </g>
      </g>
    </svg>
  );
}
