"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import * as Tabs from "@radix-ui/react-tabs";
import * as Dialog from "@radix-ui/react-dialog";
import type {
  SimulationSet,
  Section,
  SimulationTask,
  AssessmentRun,
  SafeSimulationAttempt,
  Json,
} from "@/lib/db/types";
import type { Grade } from "@/lib/validation/inputs";
import { post } from "@/lib/client-http";
import { submitOnEnter } from "@/lib/forms";
import {
  patientIdentifierSignals,
  PRIVACY_NOTICE,
  PRIVACY_LIMIT,
} from "@/lib/validation/privacy";
import { Structured, Markdown } from "./markdown";
import { Feedback } from "./lesson";
import { Card, Progress } from "./ui";
function Timer({
  deadline,
  onExpire,
}: {
  deadline: string;
  onExpire: () => void;
}) {
  const [remaining, setRemaining] = useState<number | null>(null);
  const fired = useRef(false);
  const expire = useRef(onExpire);
  useEffect(() => {
    expire.current = onExpire;
  }, [onExpire]);
  useEffect(() => {
    const update = () => {
      const seconds = Math.max(
        0,
        Math.ceil((Date.parse(deadline) - Date.now()) / 1000),
      );
      setRemaining(seconds);
      if (seconds === 0 && !fired.current) {
        fired.current = true;
        expire.current();
      }
    };
    update();
    const id = setInterval(update, 1000);
    return () => clearInterval(id);
  }, [deadline]);
  return (
    <span className="timer" role="timer" aria-label="Kalan süre">
      {remaining === null
        ? "…"
        : `${Math.floor(remaining / 60)
            .toString()
            .padStart(2, "0")}:${(remaining % 60).toString().padStart(2, "0")}`}
    </span>
  );
}
function ListeningPlayer({
  taskCode,
  runId,
}: {
  taskCode: string;
  runId: string;
}) {
  const [busy, setBusy] = useState(false);
  const [audioUrl, setAudioUrl] = useState("");
  const [error, setError] = useState("");
  return (
    <div className="audio-card">
      <div className="row spread">
        <div>
          <div className="eyebrow">HÖREN · ORIGINAL ÜBUNGSAUDIO</div>
          <small>Bir kez dinle; transkript bölüm bitene kadar gizlidir.</small>
        </div>
        {!audioUrl && (
          <button
            type="button"
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                const result = await post<{ audioUrl: string }>(
                  "/api/simulations/audio",
                  { taskCode, runId },
                );
                setAudioUrl(result.audioUrl);
              } catch (caught) {
                setError((caught as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {busy ? "Ses hazırlanıyor…" : "Sesi aç"}
          </button>
        )}
      </div>
      {audioUrl && (
        <audio className="audio-player" controls preload="none" src={audioUrl}>
          Tarayıcın ses oynatmayı desteklemiyor.
        </audio>
      )}
      <small>Bu, yapay zekâ tarafından üretilmiş sabit çalışma sesidir.</small>
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
function Task({
  task,
  run,
  submitted,
  kind,
  sectionCode,
}: {
  task: SimulationTask;
  run: AssessmentRun;
  submitted?: SafeSimulationAttempt;
  kind: string;
  sectionCode: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [response, setResponse] = useState(submitted?.response_text ?? "");
  const [review, setReview] = useState<Json | null>(null);
  const [grade, setGrade] = useState<Grade | null>(null);
  const router = useRouter();
  const options = Array.isArray(task.public_payload.options)
    ? task.public_payload.options.map(String)
    : [];
  const signals = patientIdentifierSignals(response);
  const accepted = Boolean(submitted);
  const canReview =
    accepted && (kind === "FSP_CASE" || Boolean(run.finished_at));
  const prompt = Object.fromEntries(
    Object.entries(task.public_payload).filter(
      ([k]) => !["options", "rubric_code"].includes(k),
    ),
  );
  return (
    <Card>
      <div className="eyebrow">{task.task_code}</div>
      <Structured value={prompt} />
      {sectionCode === "HOEREN" && (
        <ListeningPlayer taskCode={task.task_code} runId={run.id} />
      )}
      {accepted ? (
        <p className="alert">
          Yanıt kaydedildi.{" "}
          {run.finished_at
            ? "Bölüm tamamlandı."
            : "Bölüm sürerken doğruluk geri bildirimi verilmez."}
        </p>
      ) : (
        !run.finished_at && (
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError("");
              const f = new FormData(e.currentTarget);
              try {
                await post("/api/simulations/submit", {
                  taskCode: task.task_code,
                  runId: run.id,
                  ...(options.length
                    ? { selectedAnswer: f.get("choice") }
                    : { response }),
                });
                router.refresh();
              } catch (err) {
                setError((err as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            {options.length ? (
              <fieldset className="choices" disabled={busy}>
                <legend className="sr-only">Bir yanıt seç</legend>
                {options.map((label, i) => (
                  <label className="choice" key={i}>
                    <input
                      type="radio"
                      name="choice"
                      required
                      value={String.fromCharCode(65 + i)}
                    />
                    <span>
                      <strong>{String.fromCharCode(65 + i)}.</strong> {label}
                    </span>
                  </label>
                ))}
              </fieldset>
            ) : (
              <label className="field">
                <span>
                  Almanca yanıtın{" "}
                  {kind === "FSP_CASE" ? "(yalnızca sentetik vaka)" : ""}
                </span>
                <textarea
                  required
                  minLength={3}
                  maxLength={16000}
                  value={response}
                  onChange={(e) => setResponse(e.target.value)}
                  onKeyDown={submitOnEnter}
                  disabled={busy}
                />
              </label>
            )}
            {signals.length > 0 && (
              <p className="alert danger" role="alert">
                Tanımlayıcı bilgi olabilir: {signals.join(", ")}. Yanıtı
                anonimleştir.
              </p>
            )}
            <button className="button" disabled={busy || signals.length > 0}>
              {busy ? "Kaydediliyor…" : "Yanıtı gönder"}
            </button>
          </form>
        )
      )}
      {canReview && (
        <div className="row" style={{ marginTop: 18 }}>
          <button
            className="button secondary"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError("");
              try {
                setReview(
                  await post<Json>("/api/simulations/review", {
                    taskCode: task.task_code,
                    runId: run.id,
                  }),
                );
              } catch (e) {
                setError((e as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            İncelemeyi aç
          </button>
          {!options.length && run.finished_at && submitted?.response_text && (
            <button
              className="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError("");
                try {
                  const data = await post<{ grade: Grade }>(
                    "/api/simulations/grade",
                    { taskCode: task.task_code, runId: run.id },
                  );
                  setGrade(data.grade);
                  router.refresh();
                } catch (e) {
                  setError((e as Error).message);
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Değerlendiriliyor…" : "Ölçütlerle değerlendir"}
            </button>
          )}
        </div>
      )}
      {error && (
        <p className="alert danger feedback" role="alert">
          {error}
        </p>
      )}
      {review && (
        <details open>
          <summary>Gönderim sonrası inceleme</summary>
          <Structured value={review} revealProtected />
        </details>
      )}
      {grade && <Feedback grade={grade} />}
    </Card>
  );
}
export function Simulation({
  set,
  sections,
  tasks,
  runs,
  attempts,
  audioReady,
}: {
  set: SimulationSet;
  sections: Section[];
  tasks: SimulationTask[];
  runs: AssessmentRun[];
  attempts: SafeSimulationAttempt[];
  audioReady: boolean;
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState<AssessmentRun | null>(null);
  async function finish(run: AssessmentRun) {
    setBusy(true);
    try {
      await post("/api/simulations/finish", { runId: run.id });
      setConfirm(null);
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="stack">
      {set.kind === "FSP_CASE" && (
        <div className="alert">
          <strong>{PRIVACY_NOTICE}</strong>
          <p>{PRIVACY_LIMIT}</p>
          <small>
            GENERIC_BAEK · deutscher kater iç hazırbulunuşluk rubriği; resmî bir
            eyalet puanlama formu değildir.
          </small>
        </div>
      )}
      <Tabs.Root defaultValue={sections[0]?.code}>
        <Tabs.List
          className="segmented"
          aria-label="Sınav modülleri"
          style={{ flexWrap: "wrap", marginBottom: 25 }}
        >
          {sections.map((s) => (
            <Tabs.Trigger key={s.id} value={s.code}>
              {s.name}
            </Tabs.Trigger>
          ))}
        </Tabs.List>
        {sections.map((section) => {
          const run = runs.find((r) => r.assessment_section_id === section.id);
          const sectionTasks = tasks.filter(
            (t) => t.assessment_section_id === section.id,
          );
          const answers = attempts.filter(
            (a) => a.assessment_run_id === run?.id,
          );
          const unavailable = section.code === "HOEREN" && !audioReady;
          return (
            <Tabs.Content
              key={section.id}
              value={section.code}
              className="stack"
            >
              <Card>
                <div className="row spread">
                  <div>
                    <div className="eyebrow">
                      EXAM MODE · {section.duration_minutes} DAKİKA
                    </div>
                    <h2>{section.name}</h2>
                  </div>
                  {run?.deadline_at && !run.finished_at && (
                    <Timer
                      deadline={run.deadline_at}
                      onExpire={() => finish(run)}
                    />
                  )}
                </div>
                {section.code === "SPRECHEN" && (
                  <p className="alert">
                    Şimdilik yazılı konuşma dökümüyle çalışılır. Ses kaydı
                    olmadan telaffuz ve akıcılık kesin olarak ölçülemez.
                  </p>
                )}
                {unavailable && (
                  <p className="alert">
                    Dinleme sesi henüz hazır değil. Hören süreli çalışması şu
                    anda kullanılamıyor; transkript gönderim öncesi gösterilmez.
                  </p>
                )}
                {run ? (
                  <>
                    <Progress
                      value={answers.length}
                      max={sectionTasks.length}
                      label="Gönderilen görevler"
                    />
                    <p className="muted">
                      {answers.length}/{sectionTasks.length} yanıt kaydedildi.{" "}
                      {run.finished_at
                        ? `Bölüm tamamlandı. ${run.percentage_score !== null ? `Sonuç: %${run.percentage_score}` : "Açık görevler ölçütlerle değerlendirilebilir."}`
                        : "Gönderilen yanıt değiştirilemez; sonuç bölüm sonunda açılır."}
                    </p>
                  </>
                ) : (
                  <p className="muted">
                    Başladığında süre sunucuda kaydedilir. Sayfayı kapatmak veya
                    yenilemek süreyi sıfırlamaz.
                  </p>
                )}
                <div className="row">
                  {(!run || run.finished_at) && (
                    <button
                      className="button"
                      disabled={busy || unavailable}
                      onClick={async () => {
                        setBusy(true);
                        setError("");
                        try {
                          await post("/api/simulations/start", {
                            setCode: set.code,
                            sectionCode: section.code,
                            newAttempt: Boolean(run),
                          });
                          router.refresh();
                        } catch (e) {
                          setError((e as Error).message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      {run ? "Yeni süreli deneme" : "Bölümü başlat"}
                    </button>
                  )}
                  {run && !run.finished_at && (
                    <button
                      className="button quiet"
                      onClick={() => setConfirm(run)}
                    >
                      Bölümü bitir
                    </button>
                  )}
                </div>
              </Card>
              {section.code === "LESEN" && set.metadata.source_blocks && (
                <details className="card">
                  <summary>Lesen kaynak metinleri</summary>
                  <Structured value={set.metadata.source_blocks} />
                </details>
              )}
              {set.kind === "FSP_CASE" && section.section_order > 1 && (
                <details className="card">
                  <summary>Önceki aşamalardaki kendi notların</summary>
                  {attempts
                    .filter(
                      (a) => a.assessment_run_id !== run?.id && a.response_text,
                    )
                    .map((a) => (
                      <div className="example" key={a.id}>
                        <Markdown>{a.response_text!}</Markdown>
                      </div>
                    ))}
                </details>
              )}
              {run &&
                sectionTasks.map((task) => (
                  <Task
                    key={`${run.id}-${task.id}`}
                    task={task}
                    run={run}
                    submitted={answers.find(
                      (a) => a.simulation_task_id === task.id,
                    )}
                    kind={set.kind}
                    sectionCode={section.code}
                  />
                ))}
            </Tabs.Content>
          );
        })}
      </Tabs.Root>
      {error && (
        <p className="alert danger" role="alert">
          {error}
        </p>
      )}
      <Dialog.Root
        open={Boolean(confirm)}
        onOpenChange={(open) => {
          if (!open) setConfirm(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content className="dialog-content">
            <Dialog.Title>Bölümü bitir?</Dialog.Title>
            <Dialog.Description>
              Gönderilmemiş görevler yanıtsız sayılacak. Bu denemeye yeni yanıt
              eklenemeyecek.
            </Dialog.Description>
            <div className="row" style={{ marginTop: 20 }}>
              <Dialog.Close className="button secondary">
                Çalışmaya dön
              </Dialog.Close>
              <button
                className="button"
                disabled={busy}
                onClick={() => {
                  if (confirm) void finish(confirm);
                }}
              >
                Bölümü bitir
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
