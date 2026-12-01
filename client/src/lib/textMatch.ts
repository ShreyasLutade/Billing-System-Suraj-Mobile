import { matchesElasticSearch } from "./elasticSearch";

/**
 * Search that doesn't care about spaces: "iphone15", "iphone 15" and
 * "iPhone   15 " all find "iPhone 15". Same matcher as the mobile shop.
 */
export function textMatch(haystack: string, query: string) {
  return matchesElasticSearch(haystack, query);
}
