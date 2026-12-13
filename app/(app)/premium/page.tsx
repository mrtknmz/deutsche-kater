import { PageHeading } from "@/components/ui";
import { Plans } from "@/components/billing-actions";
import styles from "@/components/billing.module.css";
import { requirePageMember } from "@/lib/auth/member";
import {
  enforced,
  paddleEnvironment,
  readSubscription,
} from "@/lib/billing/access";
import { checkoutReady } from "@/lib/billing/paddle";
import { premium } from "@/lib/billing/config";

export const metadata = { title: "Premium" };
const features = [
  ["Dersler, alıştırmalar ve kelime listeleri", "Dahil", "Dahil"],
  ["AI öğretmen", "Toplam 3 soru", "Dahil"],
  ["AI ile çeviri, seslendirme ve yazılı yanıt yorumu", "—", "Dahil"],
  ["Goethe ve FSP simülasyonları", "—", "Planlanıyor"],
  ["Sesli pratik", "—", "Yakında · " + premium.voiceMinutesPerMonth + " dk/ay"],
];
export default async function Page() {
  const member = await requirePageMember();
  const enabled = enforced();
  const environment = paddleEnvironment();
  const row = enabled
    ? await readSubscription(member).catch(() => undefined)
    : null;
  const existing = row && row.status !== "canceled";
  const available =
    enabled && row !== undefined && !existing && checkoutReady();
  return (
    <div className={styles.page}>
      <PageHeading title="Premium">
        Dersler, alıştırmalar ve kelime listeleri ücretsiz. Öğretmene ilk üç
        sorunu ücretsiz sorabilirsin.
      </PageHeading>
      {existing ? (
        <a className="text-link" href="/settings">
          Aboneliğimi yönet →
        </a>
      ) : (
        <>
          {!enabled ? (
            <p className="alert">
              Premium kilidi kapalı. Çalışmaya abonelik olmadan devam
              edebilirsin.
            </p>
          ) : !available ? (
            <p role="status" className="alert">
              Şu anda yeni abonelik başlatılamıyor.
            </p>
          ) : (
            environment === "sandbox" && (
              <p className="alert">
                Paddle test ortamındasın. Yalnızca test kartı kullan.
              </p>
            )
          )}
          <Plans environment={environment} available={available} />
          <p className="muted">
            Ödeme öncesinde vergi dahil son tutarı Paddle’da görebilirsin.
            Yenilemeyi Ayarlar’dan iptal edebilirsin.
          </p>
        </>
      )}
      <h2>Planları karşılaştır</h2>
      <table className={styles.comparison}>
        <thead>
          <tr>
            <th scope="col">Özellik</th>
            <th scope="col">Ücretsiz</th>
            <th scope="col">Premium</th>
          </tr>
        </thead>
        <tbody>
          {features.map(([feature, free, paid]) => (
            <tr key={feature}>
              <th scope="row">{feature}</th>
              <td>{free}</td>
              <td>{paid}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">
        Simülasyonlar ve sesli pratik henüz kullanıma açık değil. Aylık ses
        süresi değişebilir.
      </p>
    </div>
  );
}
