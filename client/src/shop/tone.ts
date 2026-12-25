/** Colour names staff type ("Titanium Blue", "Matte Black") → a real tint. */
const TONES: Array<[RegExp, string]> = [
  [/rose|pink|peach|blush/i, "#e9a9b4"],
  [/red|scarlet|crimson|maroon|wine/i, "#b3202f"],
  [/orange|copper|coral|sunset|bronze/i, "#d9743a"],
  [/gold|yellow|champagne|sand|desert|amber/i, "#d8b36a"],
  [/lime|mint|emerald|green|olive|forest|jade/i, "#3f8f6d"],
  [/teal|aqua|turquoise|cyan|sea|ocean/i, "#1f8d98"],
  [/navy|midnight|indigo/i, "#22304f"],
  [/blue|sky|azure|cobalt|ice/i, "#4d7fc4"],
  [/purple|violet|lavender|lilac|orchid|mauve/i, "#8d7bc0"],
  [/white|starlight|pearl|ivory|cream|snow/i, "#e9ece9"],
  [/silver|platinum/i, "#c3cbcd"],
  [/natural|titanium|grey|gray|graphite|space|stone|smoke/i, "#8b8f8f"],
  [/brown|coffee|leather|tan/i, "#8a614a"],
  [/black|onyx|carbon|dark|shadow/i, "#262b2e"],
];

export function toneOf(color: string) {
  return TONES.find(([re]) => re.test(color))?.[1] ?? "#5e7f83";
}
