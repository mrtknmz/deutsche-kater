import { PageHeading } from "@/components/ui";
import { R19Catalog } from "@/components/r19-catalog";
import { getR19Catalog } from "@/lib/r19/source";
export default async function Page() {
  return (
    <>
      <PageHeading title="Ders" visuallyHidden />
      <R19Catalog catalog={await getR19Catalog()} />
    </>
  );
}
