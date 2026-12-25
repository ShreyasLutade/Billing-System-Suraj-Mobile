/**
 * Does this cover or glass fit the customer's phone? Staff write what an item
 * fits either as a model ("Vivo Y29 5G") or only as a brand ("Vivo").
 */
const API = (import.meta.env.VITE_API_URL || "/api").replace(/\/$/, "");

// Same list as server/src/lib/phoneBrand.ts.
const BRANDS: Array<[RegExp, string]> = [
  [/\b(iphone|ipad|apple)/i, "Apple"],
  [/\b(samsung|galaxy)/i, "Samsung"],
  [/\bone\s?plus|\bnord\b/i, "OnePlus"],
  [/\bi\s?qoo/i, "iQOO"],
  [/\bvivo/i, "Vivo"],
  [/\boppo/i, "Oppo"],
  [/\b(realme|narzo)/i, "realme"],
  [/\bredmi/i, "Redmi"],
  [/\bpoco/i, "Poco"],
  [/\b(xiaomi|mi)\b/i, "Xiaomi"],
  [/\b(motorola|moto)/i, "Motorola"],
  [/\bnothing|\bcmf\b/i, "Nothing"],
  [/\b(google|pixel)/i, "Google"],
  [/\binfinix/i, "Infinix"],
  [/\btecno/i, "Tecno"],
  [/\bitel/i, "itel"],
  [/\blava/i, "Lava"],
  [/\bnokia/i, "Nokia"],
  [/\bhonor/i, "Honor"],
  [/\bmicromax/i, "Micromax"],
  [/\bjio/i, "Jio"],
  [/\basus|\brog\b/i, "Asus"],
];
const NOISE =
  /apple|iphone|samsung|galaxy|one\s?plus|vivo|oppo|realme|redmi|poco|xiaomi|\bmi\b|motorola|moto|nothing|google|infinix|tecno|itel|lava|nokia|honor|micromax|asus|\b\d+\s*[gt]b\b|\b(back|cover|case|glass|tempered|screen|guard|mobile|phone|for)\b/g;

export type Model = { brand: string; key: string; net: string };

export function parseModel(name: string): Model {
  const low = name.toLowerCase().replace(/\+/g, " plus ");
  const net = low.match(/([45])\s?g\b(?!b)/)?.[1] ?? "";
  return {
    brand: BRANDS.find(([re]) => re.test(name))?.[1] ?? "",
    key: low.replace(NOISE, " ").replace(/(^|\s)[45]\s?g\b/g, " ").replace(/[^a-z0-9]/g, ""),
    net,
  };
}

/** "Vivo Y20 / Y12s" is two models of the same brand. */
const split = (fit: string) => {
  const parts = fit.split(/[/,|&]/).map(parseModel).filter((m) => m.brand || m.key);
  return parts.map((m) => ({ ...m, brand: m.brand || parts[0].brand }));
};

/** "iPhone 13 Clear Cover" names the iPhone 13; "iPhone 13 Pro Cover" does not. */
function named(name: string, mine: Model) {
  const it = parseModel(name);
  if (!mine.key || !it.brand || it.brand !== mine.brand || (it.net && mine.net && it.net !== mine.net)) return false;
  const words = name.toLowerCase().replace(/\+/g, " plus ").replace(NOISE, " ").split(/[^a-z0-9]+/).filter((w) => w && !/^[45]g$/.test(w));
  return words.some((_, from) => {
    let joined = "";
    for (let i = from; i < words.length && joined.length < mine.key.length; i += 1) {
      joined += words[i];
      if (joined === mine.key) return !/^(pro|max|plus|ultra|mini|lite|fe|prime|power|neo|air|turbo|edge|fusion|[a-z])$/.test(words[i + 1] ?? "");
    }
    return false;
  });
}

/** model: the shop named this phone on it · brand: only the brand is named · "": not named, so not shown for it */
export type Fit = "model" | "brand" | "";

export function fitOf(item: { name: string; fits: string[] }, mine: Model): Fit {
  const sameBrand = (b: string) => !b || !mine.brand || b === mine.brand;
  if (!item.fits.length) {
    if (named(item.name, mine)) return "model";
    const { brand } = parseModel(item.name);
    return brand && brand === mine.brand ? "brand" : "";
  }
  let best: Fit = "";
  for (const fit of item.fits.flatMap(split)) {
    if (!sameBrand(fit.brand)) continue;
    if (mine.key && fit.key === mine.key && (!fit.net || !mine.net || fit.net === mine.net)) return "model";
    if (fit.brand && fit.brand === mine.brand && (!fit.key || !mine.key)) best = "brand";
  }
  return best;
}

/** Best names for what is typed so far (every word must be in the name), models we have items for first. */
export function suggestModels(names: string[], typed: string, inShop = new Set<string>(), limit = 6) {
  const words = typed.toLowerCase().replace(/([a-z])(\d)/g, "$1 $2").split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const whole = words.join("");
  const seen = new Set<string>();
  return names
    .map((name) => {
      const flat = name.toLowerCase().replace(/\s+/g, "");
      if (!words.every((w) => flat.includes(w)) || !flat.includes(words[0])) return null;
      const at = flat.indexOf(whole);
      return { name, score: (at === 0 ? 0 : at > 0 ? 100 : 200) + (inShop.has(name) ? 0 : 50) + name.length };
    })
    .filter((r) => r !== null)
    .sort((a, b) => a.score - b.score || a.name.localeCompare(b.name))
    .filter(({ name }) => {
      const m = parseModel(name);
      const id = `${m.brand}|${m.key}|${m.net}`;
      return m.key && !seen.has(id) && seen.add(id);
    })
    .slice(0, limit)
    .map((r) => r.name);
}

let names: Promise<string[]> | null = null;
export function loadModelNames() {
  names ??= fetch(`${API}/shop/models`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
    .then((r: { data: string[] }) => r.data)
    .catch(() => {
      names = null;
      return [];
    });
  return names;
}

/* Remembered on this device, so glass opens already filled after covers. */
const MY = "shop_my_model";
export const readMyModel = () => {
  try {
    return localStorage.getItem(MY) ?? "";
  } catch {
    return "";
  }
};
export const saveMyModel = (model: string) => {
  try {
    if (model) localStorage.setItem(MY, model);
    else localStorage.removeItem(MY);
  } catch {
    /* private mode */
  }
};
