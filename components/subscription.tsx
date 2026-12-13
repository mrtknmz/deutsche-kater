import { requirePageMember } from "@/lib/auth/member";
import { enforced, isActive, readSubscription } from "@/lib/billing/access";
import { premium } from "@/lib/billing/config";
import { DateText } from "./ui";
import { Portal } from "./billing-actions";
import styles from "./billing.module.css";

const labels = {
  active: "Aktif",
  canceled: "İptal edildi",
  past_due: "Ödeme gecikti",
  paused: "Duraklatıldı",
  trialing: "Deneme dönemi",
};
export async function BillingSettings({ checkout }: { checkout: boolean }) {
  // Keep cancellation available when enforcement is temporarily disabled.
  if (!enforced() && !process.env.PADDLE_API_KEY) return null;
  const member = await requirePageMember();
  const row = await readSubscription(member).catch(() => undefined);
  if (!enforced() && !row) return null;
  return (
    <section
      className={"card study-settings " + styles.account}
      aria-labelledby="subscription"
    >
      <h2 id="subscription">Aboneliğim</h2>
      {row === undefined ? (
        <p role="status">Abonelik bilgisi şu anda alınamıyor.</p>
      ) : (
        <>
          {checkout && !isActive(row) && (
            <p role="status">
              Ödeme onayı bekleniyor. Biraz sonra{" "}
              <a className="text-link" href="/settings">
                durumu yenileyebilirsin.
              </a>
            </p>
          )}
          {row ? (
            <>
              <p>
                <strong>Premium · {premium.plans[row.plan].label}</strong> —{" "}
                {row.status === "active" && !isActive(row)
                  ? "Süresi doldu"
                  : labels[row.status]}
              </p>
              {isActive(row) && (
                <p>
                  {row.cancel_at_period_end
                    ? "Erişim bitiş tarihi"
                    : "Yenileme tarihi"}{" "}
                  <DateText value={row.current_period_end} />
                </p>
              )}
              <Portal />
            </>
          ) : (
            <p>Ücretsiz plan</p>
          )}
          {(!row || row.status === "canceled") && (
            <a className="text-link" href="/premium">
              Premium planlarını incele →
            </a>
          )}
        </>
      )}
    </section>
  );
}
