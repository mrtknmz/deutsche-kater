"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import type { Preferences } from "@/lib/db/types";
import { post } from "@/lib/client-http";
import {
  preferenceValues,
  type PreferencesInput,
} from "@/lib/validation/inputs";

function fields(
  p: Pick<
    Preferences,
    "daily_minutes_target" | "preferred_study_time" | "fast_track_enabled"
  >,
) {
  return {
    minutes: String(p.daily_minutes_target),
    time: p.preferred_study_time?.slice(0, 5) ?? "",
    short: p.fast_track_enabled,
  };
}

export function SettingsForm({ preferences: p }: { preferences: Preferences }) {
  const [baseline, setBaseline] = useState(() => fields(p));
  const [values, setValues] = useState(baseline);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{
    text: string;
    error: boolean;
  } | null>(null);
  const router = useRouter();
  const changed =
    values.minutes !== baseline.minutes ||
    values.time !== baseline.time ||
    values.short !== baseline.short;
  return (
    <form
      className="settings-form"
      onChange={() => setMessage(null)}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy || !changed) return;
        const patch: PreferencesInput = {};
        if (values.minutes !== baseline.minutes)
          patch.daily_minutes_target = Number(values.minutes);
        if (values.time !== baseline.time)
          patch.preferred_study_time = values.time || null;
        if (values.short !== baseline.short)
          patch.fast_track_enabled = values.short;
        setBusy(true);
        setMessage(null);
        try {
          const saved = preferenceValues.parse(
            await post<unknown>("/api/preferences", patch),
          );
          const current = fields(saved);
          setBaseline(current);
          setValues(current);
          setMessage({ text: "Tercihlerin kaydedildi.", error: false });
          router.refresh();
        } catch (err) {
          setMessage({ text: (err as Error).message, error: true });
        } finally {
          setBusy(false);
        }
      }}
    >
      <label className="field">
        <span>Günlük çalışma hedefi (dakika)</span>
        <input
          type="number"
          min={10}
          max={720}
          name="minutes"
          required
          value={values.minutes}
          onChange={(e) => setValues({ ...values, minutes: e.target.value })}
          disabled={busy}
        />
      </label>
      <label className="field">
        <span>Tercih edilen saat</span>
        <input
          type="time"
          name="time"
          value={values.time}
          onChange={(e) => setValues({ ...values, time: e.target.value })}
          disabled={busy}
        />
      </label>
      <label className="row">
        <input
          style={{ width: "auto" }}
          type="checkbox"
          name="short"
          checked={values.short}
          onChange={(e) => setValues({ ...values, short: e.target.checked })}
          disabled={busy}
        />
        <span>Yeni konular için daha kısa çalışma süreleri öner</span>
      </label>
      <button className="button" disabled={busy || !changed}>
        {busy ? "Kaydediliyor…" : "Tercihleri kaydet"}
      </button>
      {message && (
        <p
          className={"alert " + (message.error ? "danger" : "feedback")}
          role={message.error ? "alert" : "status"}
        >
          {message.text}
        </p>
      )}
    </form>
  );
}
