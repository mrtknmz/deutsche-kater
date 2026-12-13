import { getPreferences } from "@/lib/db/queries";
import { PageHeading, Card } from "@/components/ui";
import { SettingsForm } from "@/components/settings-form";
export default async function Page() {
  return (
    <>
      <PageHeading title="Ayarlar" visuallyHidden />
      <Card className="study-settings">
        <SettingsForm preferences={await getPreferences()} />
      </Card>
    </>
  );
}
