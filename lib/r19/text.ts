/** Plain text from the same Markdown syntax tree used by the source package. */
export function sourceText(value: unknown): string {
  if (!value || typeof value !== "object" || Array.isArray(value)) return "";
  const node = value as {
    type?: unknown;
    value?: unknown;
    children?: unknown[];
  };
  if (typeof node.value === "string") return node.value;
  if (node.type === "break") return "\n";
  if (!Array.isArray(node.children)) return "";
  const separator = ["root", "list", "listItem", "table"].includes(
    String(node.type),
  )
    ? "\n"
    : node.type === "tableRow"
      ? "\t"
      : "";
  return node.children.map(sourceText).join(separator);
}
export function normalizedSourceText(text: string): string {
  return text.normalize("NFC").replace(/\s+/gu, " ").trim();
}
export function foldedSearch(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replaceAll("ı", "i")
    .replaceAll("ß", "ss");
}
