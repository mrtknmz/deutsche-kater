import Image from "next/image";
import { LoginForm } from "@/components/login-form";
import { studyReturnPath } from "@/lib/auth/return-path";
import { siteName } from "@/lib/site-brand";
import { publicSupabaseConfig } from "@/lib/supabase/env";
import styles from "./login.module.css";

export default async function Login({
  searchParams,
}: {
  searchParams: Promise<{ denied?: string; next?: string }>;
}) {
  const params = await searchParams;
  return (
    <main className={styles.page}>
      <div className={styles.art} aria-hidden="true" />
      <section className={styles.entry} aria-labelledby="login-heading">
        <div className={styles.form}>
          <h1 id="login-heading" className={styles.brand}>
            <Image
              src="/logo-deutscher-kater.png"
              alt={siteName}
              width={159}
              height={159}
              className={styles.lightMark}
              sizes="(max-width: 1010px) 122px, (max-width: 1320px) 12vw, 159px"
              loading="eager"
            />
            <Image
              src="/logo-deutscher-kater-dark.png"
              alt={siteName}
              width={159}
              height={159}
              className={styles.darkMark}
              sizes="(max-width: 1010px) 122px, (max-width: 1320px) 12vw, 159px"
              loading="eager"
            />
          </h1>
          <LoginForm
            ready={Boolean(publicSupabaseConfig())}
            denied={params.denied === "1"}
            destination={studyReturnPath(params.next)}
          />
        </div>
      </section>
    </main>
  );
}
