"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type {
  ObjectiveBundle,
  Exercise,
  Json,
  ProductionAttempt,
} from "@/lib/db/types";
import type { Grade } from "@/lib/validation/inputs";
import { patientIdentifierSignals } from "@/lib/validation/privacy";
import { adaptiveDepth } from "@/lib/learning-engine/mastery";
import { post } from "@/lib/client-http";
import { submitOnEnter } from "@/lib/forms";
import { Card, DateText } from "./ui";
import { Markdown, Structured } from "./markdown";
function mergeStructuredReview(
  value: Json,
  review: Json | null | undefined,
): Json {
  if (
    review &&
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    typeof review === "object" &&
    review !== null &&
    !Array.isArray(review)
  ) {
    return { ...value, ...review };
  }
  return value;
}
const steps = [
  ["core", "Kernidee"],
  ["examples", "Örnekler"],
  ["contrast", "Karşıtlık"],
  ["errors", "Fehlerfalle"],
  ["practice", "Kontrollü pratik"],
  ["production", "Üretim / transfer"],
  ["mastery", "Mastery"],
] as const;
export function Feedback({ grade }: { grade: Grade }) {
  return (
    <div className="feedback stack">
      <p className="alert">{grade.explanationTr}</p>
      {grade.errors.map((e, i) => (
        <div className="example" key={i}>
          <small>{e.typeCode}</small>
          <p>
            <s>{e.excerpt}</s>
            <br />
            <strong>{e.correctedForm}</strong>
          </p>
          <p>{e.explanationTr}</p>
        </div>
      ))}
      {grade.retryRequired && (
        <div className="alert">
          <strong>Şimdi yeniden dene</strong>
          <Markdown>{grade.retryTask}</Markdown>
        </div>
      )}
    </div>
  );
}
export function Confidence() {
  return (
    <label className="field">
      <span>Yanıtından ne kadar eminsin?</span>
      <select name="confidence" defaultValue="2">
        <option value="1">1 · Tahmin ediyorum</option>
        <option value="2">2 · Biraz eminim</option>
        <option value="3">3 · Eminim</option>
        <option value="4">4 · Çok eminim</option>
      </select>
    </label>
  );
}
function MCQ({ exercise, onDeep }: { exercise: Exercise; onDeep: () => void }) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{
    is_correct: boolean;
    explanation_tr: string | null;
    nextReviewAt: string;
  } | null>(null);
  const [error, setError] = useState("");
  const requestId = useRef<string | null>(null);
  const started = useRef<number | null>(null);
  useEffect(() => {
    started.current = Date.now();
  }, []);
  return (
    <form
      className="card"
      onSubmit={async (e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        setBusy(true);
        setError("");
        requestId.current ??= crypto.randomUUID();
        try {
          const data = await post<NonNullable<typeof result>>(
            "/api/learn/mcq",
            {
              exerciseCode: exercise.code,
              option: Number(f.get("option")),
              confidence: Number(f.get("confidence")),
              responseMs: Math.min(
                7200000,
                Date.now() - (started.current ?? Date.now()),
              ),
              requestId: requestId.current,
            },
          );
          setResult(data);
          if (!data.is_correct) onDeep();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Markdown>{exercise.prompt_markdown}</Markdown>
      <fieldset disabled={busy || Boolean(result)}>
        <legend className="sr-only">Yanıt seç</legend>
        <div className="choices">
          {exercise.options.map((o) => (
            <label className="choice" key={o.option_order}>
              <input
                required
                type="radio"
                name="option"
                value={o.option_order}
              />
              <span>{o.option_text}</span>
            </label>
          ))}
        </div>
        <Confidence />
      </fieldset>
      {!result && (
        <button className="button" disabled={busy}>
          {busy ? "Kontrol ediliyor…" : "Yanıtı kontrol et"}
        </button>
      )}
      {error && (
        <p role="alert" className="alert danger feedback">
          {error}
        </p>
      )}
      {result && (
        <div className="alert feedback" role="status">
          <strong>
            {result.is_correct
              ? "Doğru. Şimdi kendi örneğini üret."
              : "Bu yanıtı birlikte onaralım."}
          </strong>
          <p>{result.explanation_tr}</p>
          <small>
            Tekrar: <DateText value={result.nextReviewAt} />
          </small>
        </div>
      )}
    </form>
  );
}
export function Production({
  topicCode,
  prompt,
  onDeep,
  onSubmitted,
  initialAttempt,
}: {
  topicCode: string;
  prompt: string;
  onDeep: () => void;
  onSubmitted?: (protectedReview?: Json | null) => void;
  initialAttempt?: ProductionAttempt | null;
}) {
  const [response, setResponse] = useState(initialAttempt?.response_text ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(
    initialAttempt?.grading_status === "failed"
      ? "Bu yanıt kaydedildi; değerlendirme yeniden denenebilir."
      : "",
  );
  const [result, setResult] = useState<{
    attemptId: number;
    grade: Grade;
    nextReviewAt?: string;
    protectedReview?: Json | null;
  } | null>(
    initialAttempt?.grade
      ? {
          attemptId: initialAttempt.id,
          grade: initialAttempt.grade,
          protectedReview: initialAttempt.protectedReview,
        }
      : null,
  );
  const [retryOf, setRetryOf] = useState<number>();
  const [saved, setSaved] = useState(Boolean(initialAttempt?.grade));
  const requestId = useRef<string | null>(initialAttempt?.request_id ?? null);
  const router = useRouter();
  const signals = patientIdentifierSignals(response);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError("");
        const f = new FormData(e.currentTarget);
        requestId.current ??= crypto.randomUUID();
        try {
          const data = await post<NonNullable<typeof result>>(
            "/api/learn/production",
            {
              topicCode,
              response,
              confidence: Number(f.get("confidence")),
              requestId: requestId.current,
              retryOf,
            },
          );
          setResult(data);
          setSaved(true);
          onSubmitted?.(data.protectedReview);
          if (data.grade.retryRequired || data.grade.overallResult !== "strong")
            onDeep();
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <Markdown>
        {result?.grade.retryRequired ? result.grade.retryTask : prompt}
      </Markdown>
      <label className="field">
        <span>{retryOf ? "Yeniden yazımın" : "Almanca yanıtın"}</span>
        <textarea
          value={response}
          onChange={(e) => {
            setResponse(e.target.value);
            requestId.current = null;
          }}
          required
          minLength={3}
          maxLength={12000}
          onKeyDown={submitOnEnter}
          disabled={busy || saved}
          placeholder="Cevaba bakmadan uygula…"
        />
      </label>
      {signals.length > 0 && (
        <p role="alert" className="alert danger">
          Tanımlayıcı bilgi olabilir: {signals.join(", ")}. Yalnızca sentetik /
          anonim veri kullan.
        </p>
      )}
      <Confidence />
      {!saved && (
        <button className="button" disabled={busy || signals.length > 0}>
          {busy
            ? "Kaydediliyor ve değerlendiriliyor…"
            : error
              ? "Yanıtı yeniden değerlendir"
              : "Üretimi gönder"}
        </button>
      )}
      {error && (
        <p role="alert" className="alert danger feedback">
          {error}
        </p>
      )}
      {result && (
        <>
          <Feedback grade={result.grade} />
          {result.nextReviewAt && (
            <p className="muted">
              Sonraki tekrar: <DateText value={result.nextReviewAt} />
            </p>
          )}
          <button
            className="button secondary"
            type="button"
            onClick={() => {
              setRetryOf(
                result.grade.retryRequired ? result.attemptId : undefined,
              );
              setSaved(false);
              setResponse("");
              requestId.current = null;
            }}
          >
            {result.grade.retryRequired
              ? "Mikro alıştırmayı yeniden yaz"
              : "Yeni transfer denemesi"}
          </button>
        </>
      )}
    </form>
  );
}
export function Lesson({
  bundle,
  fastTrack,
  errorPressure,
  initialProduction,
}: {
  bundle: ObjectiveBundle;
  fastTrack: boolean;
  errorPressure: number;
  initialProduction?: ProductionAttempt | null;
}) {
  const [deep, setDeep] = useState(
    adaptiveDepth({
      fastTrack,
      performance: bundle.state?.attempts_count
        ? bundle.state.mastery_score
        : null,
      highConfidenceWrong: false,
      errorPressure,
    }) === "deep",
  );
  const [retrieved, setRetrieved] = useState(
    bundle.eligibility.unlock_state !== "OPEN_WITH_REVIEW",
  );
  const [productionSubmitted, setProductionSubmitted] = useState(
    Boolean(initialProduction?.grade),
  );
  const [protectedReview, setProtectedReview] = useState<Json | null>(
    initialProduction?.protectedReview ?? null,
  );
  const [retrieval, setRetrieval] = useState("");
  const [active, setActive] = useState("core");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    post("/api/learn/open", { topicCode: bundle.objective.topic_code }).catch(
      () =>
        setNotice(
          "Görülme kaydı kaydedilemedi. Gönderim sırasında yeniden kontrol edilecek.",
        ),
    );
  }, [bundle.objective.topic_code]);
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries)
          if (entry.isIntersecting) setActive(entry.target.id);
      },
      { rootMargin: "-5% 0px -60% 0px" },
    );
    document
      .querySelectorAll(".lesson section")
      .forEach((el) => observer.observe(el));
    return () => observer.disconnect();
  }, [retrieved]);
  const content = (suffix: string) =>
    bundle.content.find((c) => c.code.endsWith(`__${suffix}`))
      ?.structured_body ?? null;
  const compact = (v: Json): Json =>
    !deep && Array.isArray(v) ? v.slice(0, 2) : v;
  const mastery = bundle.exercises.find((e) => e.code.endsWith("__MASTERY"));
  const mcqs = bundle.exercises.filter((e) => e.options.length);
  return (
    <>
      {notice && (
        <p className="alert" role="status">
          {notice}
        </p>
      )}
      {!retrieved ? (
        <Card>
          <h2>Önce kısa bir hatırlama.</h2>
          <p>
            Bu hedef daha önce açıldı. Aşağıdaki ön bilgiyi kendi cümlelerinle
            geri çağırıp devam et.
          </p>
          {bundle.eligibility.weak_prerequisites.map((p) => (
            <p key={p.topic_code}>
              <Link className="text-link" href={`/learn/${p.topic_code}`}>
                {p.title}
              </Link>
            </p>
          ))}
          <form
            onSubmit={(event) => {
              event.preventDefault();
              if (retrieval.trim().length >= 3) setRetrieved(true);
            }}
          >
            <label className="field">
              <span>Hatırladığın kural ve bir örnek</span>
              <textarea
                value={retrieval}
                onChange={(e) => setRetrieval(e.target.value)}
                onKeyDown={submitOnEnter}
              />
            </label>
            <button
              className="button"
              type="submit"
              disabled={retrieval.trim().length < 3}
            >
              Hatırladım, hedefe geç
            </button>
          </form>
        </Card>
      ) : (
        <div className="lesson-layout">
          <ol className="steps" aria-label="Ders adımları">
            {steps.map(([id, label]) => (
              <li key={id}>
                <a
                  href={`#${id}`}
                  aria-current={active === id ? "step" : undefined}
                >
                  {label}
                </a>
              </li>
            ))}
          </ol>
          <div className="lesson stack">
            <div className="row spread">
              <span className="badge active">
                {deep ? "Deep Practice" : "Core Review"}
              </span>
              <button className="button quiet" onClick={() => setDeep(!deep)}>
                {deep ? "Kompakt görünüm" : "Ayrıntılı çalış"}
              </button>
            </div>
            {bundle.eligibility.unlock_state === "MASTERED" && (
              <p className="alert">
                Bu hedefte ustalaştın. Doğrudan üretim / transfere geçebilir,
                zamanı geldiğinde tekrar edebilirsin.{" "}
                <a href="#production" className="text-link">
                  Üretime geç →
                </a>
              </p>
            )}
            <section className="card" id="core">
              <div className="eyebrow">01 · KERNIDEE</div>
              <h2>Temel fikir</h2>
              <Structured
                value={content("MICRO_LESSON")}
                topicCode={bundle.objective.topic_code}
              />
            </section>
            <section className="card" id="examples">
              <div className="eyebrow">02 · BEISPIELE</div>
              <h2>İşlenmiş örnekler</h2>
              <Structured
                value={compact(content("EXAMPLE_SET"))}
                topicCode={bundle.objective.topic_code}
              />
            </section>
            <section className="card" id="contrast">
              <div className="eyebrow">03 · KONTRAST</div>
              <h2>Farkı gör</h2>
              <Structured
                value={compact(content("CONTRAST_SET"))}
                topicCode={bundle.objective.topic_code}
              />
            </section>
            <section className="card" id="errors">
              <div className="eyebrow">04 · FEHLERFALLE</div>
              <h2>Bu hataya dikkat</h2>
              <Structured
                value={compact(content("ERROR_SET"))}
                topicCode={bundle.objective.topic_code}
              />
            </section>
            <section id="practice" className="stack">
              <h2>05 · Kontrollü pratik</h2>
              {(deep ? mcqs : mcqs.slice(0, 1)).map((e) => (
                <MCQ key={e.id} exercise={e} onDeep={() => setDeep(true)} />
              ))}
              {!mcqs.length && (
                <p className="alert">
                  Bu hedef doğrudan üretimle ölçülür. Aşağıdaki görevi cevaba
                  bakmadan uygula.
                </p>
              )}
            </section>
            <section className="card" id="production">
              <div className="eyebrow">06 · PRODUKTION & TRANSFER</div>
              <h2>Şimdi sen kullan</h2>
              <Production
                topicCode={bundle.objective.topic_code}
                prompt={mastery?.prompt_markdown ?? bundle.objective.title}
                onDeep={() => setDeep(true)}
                onSubmitted={(review) => {
                  setProtectedReview(review ?? null);
                  setProductionSubmitted(true);
                }}
                initialAttempt={initialProduction}
              />
            </section>
            <section className="card" id="mastery">
              <div className="eyebrow">07 · MASTERY</div>
              <h2>Başarı neye benziyor?</h2>
              <Structured
                value={mergeStructuredReview(
                  content("MASTERY_GUIDE"),
                  protectedReview,
                )}
                topicCode={bundle.objective.topic_code}
                revealProtected={productionSubmitted}
                pronunciationEnabled={productionSubmitted}
              />
              <hr className="divider" />
              <p className="muted">
                Sonraki tekrar:{" "}
                <DateText value={bundle.state?.next_review_at ?? null} />
              </p>
              <p className="muted">
                Profil: {bundle.profile?.code} ·{" "}
                {bundle.profile?.offsets.map((d) => `D${d}`).join(" / ")}
              </p>
              <Link className="text-link" href="/today">
                Plana dön →
              </Link>
              <p style={{ marginTop: 20 }}>
                <Link className="text-link" href="/goethe">
                  Deep Practice → Goethe hazırbulunuşluk kontrolü
                </Link>
                <br />
                <small>
                  Resmî geçme %60; güvenli çalışma hedefi ayrı süreli
                  denemelerde %75–80.
                </small>
              </p>
            </section>
          </div>
        </div>
      )}
    </>
  );
}
