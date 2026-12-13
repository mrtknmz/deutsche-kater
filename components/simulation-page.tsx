import { notFound } from "next/navigation";
import { getSimulation } from "@/lib/db/queries";
import { setCode } from "@/lib/validation/inputs";
import { audioCapabilities } from "@/lib/audio/provider";
import { PageHeading } from "./ui";
import { Simulation } from "./simulation";
export async function SimulationPage({
  id,
  kind,
}: {
  id: string;
  kind: "GOETHE_FULL" | "FSP_CASE";
}) {
  if (!setCode.safeParse(id).success) notFound();
  const data = await getSimulation(id);
  if (data.set.kind !== kind) notFound();
  return (
    <>
      <PageHeading
        eyebrow={`${data.set.code} · TANI AMAÇLI ERİŞİM`}
        title={data.set.title}
      >
        Her bölüm kendi süresiyle başlar. Yanıtlar kaydedilir, bölüm bittiğinde
        inceleme açılır.
      </PageHeading>
      <Simulation {...data} audioReady={audioCapabilities().listening} />
    </>
  );
}
