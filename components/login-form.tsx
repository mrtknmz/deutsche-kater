"use client";
import { ArrowRight } from "lucide-react";
import { useState, useSyncExternalStore } from "react";
import { studyReturnPath } from "@/lib/auth/return-path";
import { post } from "@/lib/client-http";
const subscribeToHydration = () => () => {};
export function LoginForm({
  ready,
  denied,
  destination,
}: {
  ready: boolean;
  denied: boolean;
  destination: string | null;
}) {
  const [busy, setBusy] = useState(false);
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const available = ready && hydrated;
  const [error, setError] = useState(
    denied ? "Bu hesap özel çalışma alanının üyesi değil." : "",
  );
  return (
    <form
      className="login-form"
      method="post"
      action="/api/auth/login"
      onSubmit={async (e) => {
        e.preventDefault();
        if (!available || busy) return;
        setBusy(true);
        setError("");
        const data = new FormData(e.currentTarget);
        try {
          await post("/api/auth/login", {
            email: data.get("email"),
            password: data.get("password"),
          });
          // A full navigation avoids a Safari race where replace + refresh can
          // leave the login screen rendered even though the session cookie was
          // accepted and the destination request succeeded.
          const target = studyReturnPath(destination);
          // HTTP never receives a fragment; browsers carry it through the redirect.
          const hash = window.location.hash;
          window.location.replace(
            (target &&
              studyReturnPath(target.includes("#") ? target : target + hash)) ??
              target ??
              "/",
          );
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {!ready && (
        <p className="alert" role="status">
          Giriş şu anda kullanılamıyor.
        </p>
      )}
      <label className="field">
        <span>E-posta</span>
        <input
          required
          type="email"
          name="email"
          autoComplete="username"
          disabled={!available}
        />
      </label>
      <label className="field">
        <span>Parola</span>
        <input
          required
          type="password"
          name="password"
          autoComplete="current-password"
          minLength={1}
          disabled={!available}
        />
      </label>
      {error && (
        <p role="alert" className="alert danger">
          {error}
        </p>
      )}
      <button
        type="submit"
        className="button"
        disabled={busy || !available}
        aria-busy={busy}
      >
        Giriş <ArrowRight size={16} aria-hidden="true" />
      </button>
    </form>
  );
}
