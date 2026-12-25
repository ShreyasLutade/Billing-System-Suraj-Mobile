/** Phone brand from the model name staff type ("Redmi Note 13" → Redmi). */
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

export function phoneBrand(name: string, platform?: string) {
  if (platform === "IOS") return "Apple";
  return BRANDS.find(([re]) => re.test(name))?.[1] ?? "Other";
}
