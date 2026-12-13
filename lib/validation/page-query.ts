export type PageQuery = Record<string, string | string[] | undefined>;

/** Browser form queries and shared URLs can repeat named values. */
export function queryValue(query: PageQuery, key: string): string {
  const value = query[key];
  return (Array.isArray(value) ? value[0] : value) ?? "";
}
