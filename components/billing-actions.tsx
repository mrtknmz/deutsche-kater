"use client";

import { useState } from "react";
import { post } from "@/lib/client-http";
import { premium, type Plan } from "@/lib/billing/config";
import styles from "./billing.module.css";

type Paddle = {
  Environment: { set: (environment: "sandbox") => void };
  Initialize: (options: { token: string }) => void;
  Checkout: {
    open: (options: {
      transactionId: string;
      settings: {
        displayMode: "overlay";
        allowLogout: false;
        successUrl: string;
      };
    }) => void;
  };
};
let loading: Promise<Paddle> | undefined;

function loadPaddle(environment: "sandbox" | "production") {
  if (loading) return loading;
  loading = new Promise<Paddle>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://cdn.paddle.com/paddle/v2/paddle.js";
    script.onerror = () =>
      reject(new Error("Paddle yüklenemedi. Bağlantını kontrol edebilirsin."));
    script.onload = () => {
      try {
        const paddle = (window as Window & { Paddle?: Paddle }).Paddle;
        const token = process.env.NEXT_PUBLIC_PADDLE_CLIENT_TOKEN;
        if (!token || !paddle) throw new Error();
        if (environment === "sandbox") paddle.Environment.set("sandbox");
        paddle.Initialize({
          token,
        });
        resolve(paddle);
      } catch {
        reject(new Error("Ödeme ekranı açılamadı."));
      }
    };
    document.head.appendChild(script);
  });
  loading.catch(() => {
    loading = undefined;
  });
  return loading;
}

export function Plans({
  environment,
  available,
}: {
  environment: "production" | "sandbox";
  available: boolean;
}) {
  const [busy, setBusy] = useState<Plan | null>(null);
  const [error, setError] = useState("");
  async function open(plan: Plan) {
    if (busy) return;
    setBusy(plan);
    setError("");
    try {
      const paddle = await loadPaddle(environment);
      const { transactionId } = await post<{ transactionId: string }>(
        "/api/billing/checkout",
        { plan },
      );
      paddle.Checkout.open({
        transactionId,
        settings: {
          displayMode: "overlay",
          allowLogout: false,
          successUrl: new URL(
            "/settings?checkout=completed",
            window.location.origin,
          ).href,
        },
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Ödeme ekranı açılamadı.");
    } finally {
      setBusy(null);
    }
  }
  const format = new Intl.NumberFormat("tr-TR", {
    style: "currency",
    currency: premium.currency,
  });
  return (
    <>
      <div className={styles.plans}>
        {(["monthly", "yearly"] as const).map((plan) => {
          const { label, amount, unit } = premium.plans[plan];
          return (
            <section className={"card " + styles.plan} key={plan}>
              <h2>{label}</h2>
              <div>
                <strong>{format.format(amount)}</strong> / {unit}
              </div>
              <p className="muted">
                {plan === "monthly"
                  ? "Her ay yenilenir."
                  : "Yılda bir kez ödenir ve yenilenir."}
              </p>
              <button
                className={"button" + (plan === "monthly" ? " secondary" : "")}
                disabled={!available || !!busy}
                onClick={() => void open(plan)}
              >
                {busy === plan ? "Ödeme açılıyor…" : label + " planı seç"}
              </button>
            </section>
          );
        })}
      </div>
      {error && (
        <p role="alert" className="alert danger">
          {error}
        </p>
      )}
    </>
  );
}

export function Portal() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return (
    <>
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setError("");
          try {
            const { url } = await post<{ url: string }>(
              "/api/billing/portal",
              {},
            );
            window.location.assign(url);
          } catch {
            setBusy(false);
            setError(
              "Paddle şu anda açılamıyor. Biraz sonra yeniden deneyebilirsin.",
            );
          }
        }}
      >
        {busy ? "Paddle açılıyor…" : "Aboneliği yönet veya iptal et"}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}
