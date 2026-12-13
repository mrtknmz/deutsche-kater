import { BillingSettings } from "@/components/subscription";
import { getPreferences } from "@/lib/db/queries";
import { PageHeading, Card } from "@/components/ui";
import { SettingsForm } from "@/components/settings-form";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ checkout?: string }>;
}) {
  return (
    <>
      <PageHeading title="Ayarlar" visuallyHidden />
      <Card className="study-settings">
        <SettingsForm preferences={await getPreferences()} />
      </Card>
      <BillingSettings
        checkout={(await searchParams).checkout === "completed"}
      />
    </>
  );
}
