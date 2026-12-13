import "server-only";
import { createHash } from "node:crypto";
import { cache } from "react";
import { getMember } from "@/lib/auth/member";
import { R19_EDITION_ID } from "./source";

export function studyScopeForUser(userId: string) {
  return createHash("sha256")
    .update("r19-local-study:" + R19_EDITION_ID + ":" + userId)
    .digest("hex")
    .slice(0, 24);
}
export const localStudyScope = cache(async () =>
  studyScopeForUser((await getMember()).userId),
);
