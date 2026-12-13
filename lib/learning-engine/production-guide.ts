import { z } from "zod";

const richGuideSchema = z.object({
  task: z.string().min(1),
  criteria: z.array(z.string().min(1)).min(1),
  mode: z.string().optional(),
  threshold: z.string().optional(),
});

const compactGuideSchema = z.object({
  production_task: z.string().min(1),
  mode: z.string().optional(),
  threshold: z.string().optional(),
});

export type ProductionGuide = {
  task: string;
  criteria: string[];
  mode?: string;
  threshold?: string;
};

/**
 * Frozen v5 content has two mastery-guide shapes. Keep the route boundary
 * strict while projecting the compact shape into the same grader contract as
 * the richer criteria-bearing guide.
 */
export function parseProductionGuide(value: unknown): ProductionGuide {
  const rich = richGuideSchema.safeParse(value);
  if (rich.success) return rich.data;

  const compact = compactGuideSchema.parse(value);
  return {
    task: compact.production_task,
    criteria: [
      "Hedef görevin doğrudan karşılanması",
      "Dilsel biçimin doğru ve anlaşılır kullanılması",
      "Hedefin yeni bir bağlamda gösterilmesi",
    ],
    ...(compact.mode ? { mode: compact.mode } : {}),
    ...(compact.threshold ? { threshold: compact.threshold } : {}),
  };
}
