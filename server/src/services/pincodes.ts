import fs from "fs";
import path from "path";
import { gunzipSync } from "zlib";

/**
 * India Post PIN codes, kept with the app so the lookup needs no outside
 * service. One line per PIN: pin, city, district, state, areas split by "|".
 * (From the MIT-licensed india-pincode npm package.)
 */
let lines: Map<string, string> | null = null;

export function pincodeInfo(pin: string) {
  if (!lines) {
    const file = path.join(__dirname, "..", "..", "assets", "pincodes.tsv.gz");
    lines = new Map(gunzipSync(fs.readFileSync(file)).toString("utf8").split("\n").map((l) => [l.slice(0, 6), l.slice(7)]));
  }
  const found = lines.get(pin);
  if (!found) return null;
  const [city, district, state, areas] = found.split("\t");
  return { city, district, state, areas: areas.split("|") };
}
