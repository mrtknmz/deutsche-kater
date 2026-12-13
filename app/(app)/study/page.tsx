import { z } from "zod";
import { PageHeading } from "@/components/ui";
import { R19StudySession } from "@/components/r19-study-session";
import { R19_EDITION_ID, getR19Catalog } from "@/lib/r19/source";
import {
  scopeFromParams,
  resolveStudyScope,
  studyScopeKey,
} from "@/lib/r19/study-selection";
import { notFound } from "next/navigation";
import { localStudyScope } from "@/lib/r19/local-scope";
import { readLearningRecord } from "@/lib/r19/personal-learning-store";
import { studySession } from "@/lib/r19/personal-learning-types";
import { activeStudySession, studyItemData } from "@/lib/r19/study-session";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    key?: string;
    mode?: string;
    chapter?: string;
    topic?: string;
  }>;
}) {
  const params = await searchParams,
    key = z.uuid().safeParse(params.key).data;
  const catalog = await getR19Catalog();
  let selectedScope;
  try {
    selectedScope = scopeFromParams(params);
    resolveStudyScope(selectedScope, catalog);
  } catch {
    notFound();
  }
  const session = key
    ? await readLearningRecord("session", key, studySession)
    : await activeStudySession();
  const current = session?.value ? await studyItemData(session) : null;
  const mode =
    z.enum(["mixed", "reviews", "words", "mistakes"]).safeParse(params.mode)
      .data ??
    session?.value?.mode ??
    "mixed";
  return (
    <>
      <PageHeading title="Çalışma" visuallyHidden />
      <R19StudySession
        key={(key ?? studyScopeKey(selectedScope)) + mode}
        initial={{ session, current }}
        catalog={catalog}
        initialScope={selectedScope}
        editionId={R19_EDITION_ID}
        scope={await localStudyScope()}
        initialMode={mode}
      />
    </>
  );
}
