import { z } from "zod";
import { getR19Catalog } from "@/lib/r19/source";
import { getTutorConversation } from "@/lib/r19/tutor-history";
import { localStudyScope } from "@/lib/r19/local-scope";
import { PageHeading } from "@/components/ui";
import { Tutor } from "@/components/tutor";
import Link from "@/components/study-link";

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{
    topic?: string;
    thread?: string;
    new?: string;
    before?: string;
  }>;
}) {
  const [query, catalog, draftScope] = await Promise.all([
    searchParams,
    getR19Catalog(),
    localStudyScope(),
  ]);
  const selected = catalog.topics.find((topic) => topic.code === query.topic);
  const threadId = z.uuid().safeParse(query.thread).data;
  const before = z.coerce
    .number()
    .int()
    .positive()
    .max(Number.MAX_SAFE_INTEGER - 1)
    .safeParse(query.before).data;
  const conversation =
    query.new === "1" || (query.thread && !threadId)
      ? null
      : await getTutorConversation(
          catalog,
          threadId ? { threadId, before } : { topic: selected?.code },
        );
  return (
    <>
      <PageHeading title="Öğretmen" visuallyHidden />
      {threadId && before && (
        <p className="history-return">
          <Link className="text-link" href={`/tutor?thread=${threadId}`}>
            Son mesajları aç →
          </Link>
        </p>
      )}
      <Tutor
        key={
          (conversation?.threadId ?? selected?.code ?? "new") +
          ":" +
          (before ?? "latest")
        }
        catalog={catalog}
        initialTopic={selected?.code ?? conversation?.topicCode ?? undefined}
        initialConversation={conversation}
        draftScope={draftScope}
      />
    </>
  );
}
