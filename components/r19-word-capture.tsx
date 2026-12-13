"use client";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type {
  StudySource,
  WordProfile,
} from "@/lib/r19/personal-learning-types";
import { post } from "@/lib/client-http";

type Prepared = {
  key: string;
  phrase: string;
  source: StudySource;
  profile: WordProfile;
  existingRevision: number;
  favorite: boolean;
};
export function R19WordCapture({
  editionId,
  topicCode,
  sourceId,
  phrase,
  onClose,
  onSaved,
}: {
  editionId: string;
  topicCode: string;
  sourceId: string;
  phrase: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [prepared, setPrepared] = useState<Prepared | null>(null);
  const [error, setError] = useState("");
  const [retry, setRetry] = useState(0);
  const [manual, setManual] = useState(false);
  const [saving, setSaving] = useState(false);
  const meaningField = useRef<HTMLTextAreaElement>(null);
  const hasPrepared = prepared !== null;
  useEffect(() => {
    if (manual && hasPrepared) meaningField.current?.focus();
  }, [manual, hasPrepared]);

  function openMeaning(nextManual: boolean) {
    setError("");
    setManual(nextManual);
    setRetry((n) => n + 1);
  }

  useEffect(() => {
    const controller = new AbortController();
    void post<Prepared>(
      "/api/r19/words",
      {
        editionId,
        action: "prepare",
        topicCode,
        sourceId,
        phrase,
        ...(manual && { manual: true }),
      },
      controller.signal,
    ).then(
      (data) => {
        if (!controller.signal.aborted) {
          setPrepared(data);
          setError("");
        }
      },
      (e: unknown) => {
        if (!controller.signal.aborted)
          setError(e instanceof Error ? e.message : "Kelime hazırlanamadı.");
      },
    );
    return () => controller.abort();
  }, [editionId, topicCode, sourceId, phrase, retry, manual]);
  return (
    <Dialog.Root
      open
      onOpenChange={(next) => {
        if (!next && !saving) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content word-capture-dialog"
          onEscapeKeyDown={(e) => {
            if (saving) e.preventDefault();
          }}
        >
          <div className="r19-tutor-history-heading">
            <Dialog.Title>Kelime defterine ekle</Dialog.Title>
            <Dialog.Close
              className="translate-close"
              aria-label="Kelimeyi kapat"
              disabled={saving}
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Seçtiğin ifadeyi anlamı ve kaynak cümlesiyle kaydet.
          </Dialog.Description>
          <p className="word-expression" lang="de">
            {phrase}
          </p>
          {prepared ? (
            <form
              className="stack"
              onSubmit={async (e) => {
                e.preventDefault();
                setSaving(true);
                setError("");
                try {
                  await post("/api/r19/words", {
                    editionId,
                    action: "save",
                    topicCode,
                    sourceId,
                    sourceHash: prepared.source.sourceHash,
                    phrase: prepared.phrase,
                    profile: prepared.profile,
                    favorite: prepared.favorite,
                    expectedRevision: prepared.existingRevision,
                  });
                  onSaved();
                } catch (err) {
                  setError((err as Error).message);
                } finally {
                  setSaving(false);
                }
              }}
            >
              <label className="field">
                <span>Türkçe anlamı</span>
                <textarea
                  ref={meaningField}
                  rows={3}
                  required
                  maxLength={1000}
                  disabled={saving}
                  value={prepared.profile.meaningTr}
                  onChange={(e) =>
                    setPrepared({
                      ...prepared,
                      profile: {
                        ...prepared.profile,
                        meaningTr: e.target.value,
                      },
                    })
                  }
                />
              </label>
              {prepared.profile.explanationTr && (
                <p>{prepared.profile.explanationTr}</p>
              )}
              <WordGrammar profile={prepared.profile} />
              {prepared.profile.exampleDe && (
                <p className="word-example" lang="de">
                  {prepared.profile.exampleDe}
                </p>
              )}
              <label className="word-favorite">
                <input
                  type="checkbox"
                  checked={prepared.favorite}
                  disabled={saving}
                  onChange={(e) =>
                    setPrepared({ ...prepared, favorite: e.target.checked })
                  }
                />{" "}
                Sık çalışacaklarıma ekle
              </label>
              <div className="row">
                <button
                  className="button"
                  disabled={saving || !prepared.profile.meaningTr.trim()}
                >
                  {saving ? "Kaydediliyor…" : "Kaydet"}
                </button>
                <button
                  className="button quiet"
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                >
                  Vazgeç
                </button>
              </div>
            </form>
          ) : !error ? (
            <p role="status" className="muted">
              {manual ? "Kelime açılıyor…" : "Anlamı hazırlanıyor…"}
            </p>
          ) : null}
          {error && (
            <p className="alert danger" role="alert">
              {error}
            </p>
          )}
          {!prepared && (error || !manual) && (
            <div className="row">
              {error && (
                <button
                  type="button"
                  className="button secondary"
                  onClick={() => openMeaning(manual)}
                >
                  Yeniden dene
                </button>
              )}
              {!manual && (
                <button
                  type="button"
                  className="button quiet"
                  onClick={() => openMeaning(true)}
                >
                  Anlamı kendim yazacağım
                </button>
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
export function WordGrammar({ profile }: { profile: WordProfile }) {
  const parts = [
    profile.article && `${profile.article} ${profile.lemma}`,
    profile.plural && `Çoğul: ${profile.plural}`,
    profile.past,
    profile.valency,
  ].filter(Boolean);
  return parts.length ? (
    <p className="word-grammar">{parts.join(" · ")}</p>
  ) : null;
}
