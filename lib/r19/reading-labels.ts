import type { R19CatalogTopic } from "./types";

export const readingLabels = {
  new: "Yeni öğreniyorum",
  working: "Tekrar etmeliyim",
  comfortable: "Kullanabiliyorum",
} satisfies Record<NonNullable<R19CatalogTopic["self_assessment"]>, string>;
