type Rgb = [number, number, number];

/** Colour words staff type ("Midnight", "Sky Blue") → the shade of the phone's back. */
const SHADES: Array<[RegExp, Rgb]> = [
  [/lavender|lilac|orchid/, [190, 178, 220]],
  [/purple|violet|plum|mauve|cosmos/, [124, 104, 164]],
  [/midnight|obsidian|onyx|raven|charcoal|jet/, [34, 42, 52]],
  [/navy|deep blue|pacific|marine|indigo/, [38, 68, 112]],
  [/sky|ice|aqua|cyan|glacier|breeze|mist/, [142, 190, 216]],
  [/teal|ocean|lagoon|turquoise|peacock/, [38, 128, 136]],
  [/blue|sapphire|cobalt|ultramarine/, [70, 122, 190]],
  [/mint|sage|pista/, [168, 206, 182]],
  [/olive|forest|alpine|emerald/, [70, 98, 78]],
  [/green|jade|lime/, [98, 154, 116]],
  [/rose|blush/, [226, 182, 178]],
  [/pink|peony|magenta/, [230, 160, 180]],
  [/red|ruby|crimson|maroon|burgundy|wine/, [186, 48, 54]],
  [/orange|coral|peach|copper|sunset|apricot/, [228, 138, 102]],
  [/desert|sand|beige|bronze|champagne|latte|gold|yellow|amber/, [214, 190, 156]],
  [/brown|mocha|coffee|leather/, [116, 88, 72]],
  [/natural|titanium|stone/, [158, 154, 148]],
  [/silver|platinum|steel|chrome/, [196, 204, 210]],
  [/white|starlight|pearl|cream|ivory|porcelain|marble/, [232, 234, 232]],
  [/graphite|gr[ae]y|ash|smoke|space/, [92, 100, 108]],
  [/black|dark|night|shadow|carbon|eclipse/, [40, 45, 50]],
];

const UNKNOWN: Rgb = [86, 126, 142];

function shadeOf(color: string): Rgb {
  const name = color.toLowerCase();
  return SHADES.find(([rule]) => rule.test(name))?.[1] ?? UNKNOWN;
}

const mix = (a: Rgb, b: Rgb, t: number): Rgb =>
  a.map((v, i) => Math.round(v + (b[i] - v) * t)) as Rgb;

const css = (c: Rgb, alpha = 1) => `rgba(${c.join(",")},${alpha})`;

/** Soft backdrop for a phone's picture, tinted by the phone. */
export function backdropOf(color: string) {
  const shade = shadeOf(color);
  const light = mix(shade, [240, 246, 249], 0.78);
  const deep = mix(shade, [214, 227, 234], 0.52);
  return `linear-gradient(165deg, ${css(light)} 0%, ${css(deep)} 100%)`;
}

/** Satin in the phone's colour, and whether light words read better on it. */
export function satinOf(color: string) {
  const [r, g, b] = shadeOf(color);
  // Near black would hide the folds.
  const cloth = mix([r, g, b], [120, 140, 152], r + g + b < 180 ? 0.16 : 0);
  return { color: css(cloth), dark: 0.3 * r + 0.59 * g + 0.11 * b < 150 };
}
