import { getMember } from "@/lib/auth/member";
import { PageHeading } from "@/components/ui";
import { Wortliste } from "@/components/wortliste";
import { vocabularyManifest } from "@/lib/wortliste/source";
export default async function Page() {
  await getMember();
  const manifest = vocabularyManifest();
  return (
    <>
      <PageHeading title="Wortliste" visuallyHidden />
      <Wortliste key={manifest.hash} {...manifest} />
    </>
  );
}
