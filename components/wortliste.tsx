"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Pause,
  Play,
  RotateCcw,
  Search,
  Star,
  X,
} from "lucide-react";
import { WortlisteSpeech } from "./wortliste-speech";
import {
  shuffleVocabulary,
  vocabularyPoolIds,
  vocabularyExactIds,
  vocabularySpeechText,
  vocabularyIssueMessage,
  wordLevels,
  type VocabularyCard,
  type WordLevel,
  type WortlisteChoice,
  type VocabularyMark,
  type VocabularyPool,
  type VocabularyPoolEntry,
} from "@/lib/wortliste/types";

export function Wortliste({
  hash,
  entries,
  counts,
}: {
  hash: string;
  entries: VocabularyPoolEntry[];
  counts: Record<WordLevel, number>;
}) {
  const [choice, setChoice] = useState<WortlisteChoice>({
    level: "all",
    kind: "all",
  });
  const [pool, setPool] = useState<VocabularyPool>("all");
  const [query, setQuery] = useState("");
  const [marks, setMarks] = useState<VocabularyMark[]>([]),
    [marksReady, setMarksReady] = useState(false),
    [marksError, setMarksError] = useState(""),
    [markNotice, setMarkNotice] = useState(""),
    [savingMark, setSavingMark] = useState<string | null>(null),
    [speechBusy, setSpeechBusy] = useState(false);
  const marksRef = useRef<VocabularyMark[]>([]),
    selectionRef = useRef({ choice, pool }),
    marksRequest = useRef<AbortController | null>(null),
    markWriteRequest = useRef<AbortController | null>(null),
    marksEpoch = useRef(0),
    marksWriting = useRef(false),
    mounted = useRef(true);
  const [deck, setDeck] = useState(() => ({
    ids: shuffleVocabulary(entries.map((e) => e.id)),
    index: 0,
  }));
  const [card, setCard] = useState<VocabularyCard | null>(null),
    [error, setError] = useState<{ id: string; message: string } | null>(null),
    [retry, setRetry] = useState(0);
  const [playing, setPlaying] = useState(false),
    [seconds, setSeconds] = useState(20),
    [hidden, setHidden] = useState(false);
  const cards = useRef(new Map<string, VocabularyCard>()),
    pending = useRef(new Map<string, Promise<VocabularyCard>>()),
    controllers = useRef(new Set<AbortController>());
  const id = deck.ids[deck.index],
    current = card?.id === id ? card : null,
    issue = error && error.id === id ? error.message : "",
    queryPending = query !== (choice.query ?? "");
  const applyMarks = useCallback(
    (records: VocabularyMark[]) => {
      marksRef.current = records;
      setMarks(records);
      setMarksReady(true);
      const selected = selectionRef.current;
      if (selected.pool !== "marked") return;
      const allowed = vocabularyPoolIds(
        entries,
        selected.choice,
        new Set(records.filter((r) => r.marked).map((r) => r.id)),
      );
      if (allowed.length === 0) setPlaying(false);
      setDeck((before) => {
        const allowedSet = new Set(allowed),
          currentId = before.ids[before.index];
        const kept = before.ids.filter((key) => allowedSet.has(key));
        const keptSet = new Set(kept);
        const ids = [
          ...kept,
          ...shuffleVocabulary(allowed.filter((key) => !keptSet.has(key))),
        ];
        const index =
          currentId && ids.includes(currentId)
            ? ids.indexOf(currentId)
            : Math.max(0, Math.min(before.index, ids.length - 1));
        if (
          index === before.index &&
          ids.length === before.ids.length &&
          ids.every((key, i) => key === before.ids[i])
        )
          return before;
        return { ids, index };
      });
    },
    [entries],
  );
  const refreshMarks = useCallback(async () => {
    if (marksWriting.current) return;
    marksRequest.current?.abort();
    const controller = new AbortController();
    marksRequest.current = controller;
    const epoch = ++marksEpoch.current;
    try {
      const r = await fetch("/api/wortliste/marks", {
        cache: "no-store",
        signal: controller.signal,
      });
      const data = await r.json();
      if (!r.ok || data.hash !== hash || !Array.isArray(data.records))
        throw Error(
          typeof data.error === "string"
            ? data.error
            : "İşaretlerin şu anda açılamadı.",
        );
      if (
        controller.signal.aborted ||
        !mounted.current ||
        epoch !== marksEpoch.current
      )
        return;
      applyMarks(data.records);
      setMarksError("");
    } catch (failure) {
      if (
        !controller.signal.aborted &&
        mounted.current &&
        epoch === marksEpoch.current
      )
        setMarksError(
          vocabularyIssueMessage(failure, "İşaretlerin şu anda açılamadı."),
        );
    }
  }, [hash, applyMarks]);
  useEffect(() => {
    mounted.current = true;
    let disposed = false;
    queueMicrotask(() => {
      if (!disposed) void refreshMarks();
    });
    const refresh = () => {
      if (!document.hidden) void refreshMarks();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      mounted.current = false;
      marksRequest.current?.abort();
      markWriteRequest.current?.abort();
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [refreshMarks]);
  async function toggleMark() {
    if (!current || !marksReady || marksWriting.current) return;
    const key = current.id,
      previous = marksRef.current.find((m) => m.id === key);
    marksWriting.current = true;
    marksRequest.current?.abort();
    ++marksEpoch.current;
    const controller = new AbortController();
    markWriteRequest.current = controller;
    setSavingMark(key);
    setMarkNotice("");
    try {
      const r = await fetch("/api/wortliste/marks", {
        method: "POST",
        headers: { "content-type": "application/json" },
        signal: controller.signal,
        body: JSON.stringify({
          hash,
          id: key,
          marked: !previous?.marked,
          expectedRevision: previous?.revision ?? 0,
        }),
      });
      const data = await r.json();
      if (!r.ok)
        throw Error(
          data.error ?? "Kelime işareti doğrulanamadı. Yeniden deneyebilirsin.",
        );
      if (data.hash !== hash || data.record?.id !== key)
        throw Error("Kelime işareti doğrulanamadı.");
      if (!controller.signal.aborted && mounted.current)
        applyMarks([
          ...marksRef.current.filter((m) => m.id !== key),
          data.record,
        ]);
    } catch (failure) {
      if (!controller.signal.aborted && mounted.current)
        setMarkNotice(
          vocabularyIssueMessage(
            failure,
            "Kelime işareti doğrulanamadı. Yeniden deneyebilirsin.",
          ),
        );
    } finally {
      marksWriting.current = false;
      if (mounted.current) {
        setSavingMark(null);
        void refreshMarks();
      }
    }
  }
  const load = useCallback(
    (key: string) => {
      const cached = cards.current.get(key);
      if (cached) return Promise.resolve(cached);
      const running = pending.current.get(key);
      if (running) return running;
      const controller = new AbortController();
      controllers.current.add(controller);
      const work = (async () => {
        const r = await fetch("/api/wortliste", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ id: key, hash }),
          signal: controller.signal,
        });
        const body = await r.json();
        if (!r.ok)
          throw new Error(
            body.error ?? "Kelime hazırlanamadı. Yeniden deneyebilirsin.",
          );
        const result = body.card as VocabularyCard;
        if (!result || result.id !== key)
          throw new Error("Kelime açılamadı. Yeniden deneyebilirsin.");
        cards.current.set(key, result);
        return result;
      })().finally(() => {
        if (pending.current.get(key) === work) pending.current.delete(key);
        controllers.current.delete(controller);
      });
      pending.current.set(key, work);
      return work;
    },
    [hash],
  );
  useEffect(
    () => () => {
      for (const controller of controllers.current) controller.abort();
    },
    [],
  );
  useEffect(() => {
    const visibility = () => setHidden(document.hidden);
    visibility();
    document.addEventListener("visibilitychange", visibility);
    return () => document.removeEventListener("visibilitychange", visibility);
  }, []);
  useEffect(() => {
    if (!id) return;
    let active = true;
    void load(id)
      .then((value) => {
        if (active) {
          setCard(value);
          setError(null);
        }
      })
      .catch((e) => {
        if (active)
          setError({
            id,
            message: vocabularyIssueMessage(
              e,
              "Kelime açılamadı. Yeniden deneyebilirsin.",
            ),
          });
      });
    return () => {
      active = false;
    };
  }, [id, load, retry]);
  // Automatic playback can prepare its next two cards after the current one is ready.
  useEffect(() => {
    if (!playing || !current || hidden || queryPending) return;
    for (const next of deck.ids.slice(deck.index + 1, deck.index + 3))
      void load(next).catch(() => {});
  }, [playing, current, hidden, deck, load, queryPending]);
  const next = useCallback(() => {
    setError(null);
    setDeck((before) =>
      before.index + 1 < before.ids.length
        ? { ...before, index: before.index + 1 }
        : {
            ids: shuffleVocabulary(before.ids, before.ids[before.index]),
            index: 0,
          },
    );
  }, []);
  const previous = () => {
    setError(null);
    setDeck((before) => ({ ...before, index: Math.max(0, before.index - 1) }));
  };
  useEffect(() => {
    if (!playing || hidden || !current || issue || speechBusy || queryPending)
      return;
    const timer = window.setTimeout(next, seconds * 1000);
    return () => window.clearTimeout(timer);
  }, [
    playing,
    hidden,
    current,
    issue,
    next,
    seconds,
    speechBusy,
    queryPending,
  ]);
  const choose = useCallback(
    (value: WortlisteChoice, selectedPool = selectionRef.current.pool) => {
      const queryChanged =
        (selectionRef.current.choice.query ?? "") !== (value.query ?? "");
      for (const controller of controllers.current) controller.abort();
      pending.current.clear();
      setChoice(value);
      setPool(selectedPool);
      selectionRef.current = { choice: value, pool: selectedPool };
      setPlaying(false);
      setError(null);
      setCard(null);
      // A filter can keep the same word after cancelling its pending request.
      setRetry((before) => before + 1);
      setDeck((before) => {
        const currentId = before.ids[before.index];
        const ids = shuffleVocabulary(
          vocabularyPoolIds(
            entries,
            value,
            selectedPool === "marked"
              ? new Set(
                  marksRef.current.filter((m) => m.marked).map((m) => m.id),
                )
              : undefined,
          ),
          queryChanged ? undefined : currentId,
        );
        const exact = vocabularyExactIds(
          entries,
          value.query ?? "",
          new Set(ids),
        );
        const first =
          currentId && exact.includes(currentId)
            ? currentId
            : (exact[0] ??
              (queryChanged && currentId && ids.includes(currentId)
                ? currentId
                : undefined));
        // A requested word wins over substring matches; otherwise keep a matching current card.
        if (first) {
          ids.splice(ids.indexOf(first), 1);
          ids.unshift(first);
        }
        return { ids, index: 0 };
      });
    },
    [entries],
  );
  useEffect(() => {
    if (query === (selectionRef.current.choice.query ?? "")) return;
    const timer = window.setTimeout(() => {
      choose({ ...selectionRef.current.choice, query });
    }, 220);
    return () => window.clearTimeout(timer);
  }, [query, choose]);
  const explanation = current?.explanation;
  return (
    <div className="wortliste">
      <div className="vocabulary-pool" role="group" aria-label="Kelime havuzu">
        <button
          type="button"
          className="button secondary"
          aria-pressed={pool === "all"}
          onClick={() => choose(choice, "all")}
        >
          Tüm kelimeler
        </button>
        <button
          type="button"
          className="button secondary"
          aria-pressed={pool === "marked"}
          disabled={!marksReady}
          onClick={() => choose(choice, "marked")}
        >
          İşaretlediklerim
          {marksReady ? ` · ${marks.filter((m) => m.marked).length}` : ""}
        </button>
      </div>
      {marksError && (
        <div className="vocabulary-mark-error" role="alert">
          <p>{marksError}</p>
          <button
            className="text-link"
            type="button"
            onClick={() => void refreshMarks()}
          >
            İşaretleri yeniden yükle
          </button>
        </div>
      )}
      {markNotice && (
        <p className="vocabulary-note" role="status">
          {markNotice}
        </p>
      )}
      <div
        className="vocabulary-search"
        role="search"
        aria-label="Wortliste araması"
      >
        <Search size={18} aria-hidden="true" />
        <label className="sr-only" htmlFor="vocabulary-query">
          Kelime ara
        </label>
        <input
          id="vocabulary-query"
          type="search"
          placeholder="Kelime ara"
          autoComplete="off"
          spellCheck={false}
          value={query}
          maxLength={100}
          aria-busy={queryPending}
          onChange={(event) => {
            setQuery(event.target.value);
            setPlaying(false);
          }}
        />
        {query && (
          <button
            type="button"
            className="vocabulary-search-clear"
            aria-label="Aramayı temizle"
            onClick={() => {
              setQuery("");
              choose({ ...selectionRef.current.choice, query: "" });
            }}
          >
            <X size={17} aria-hidden="true" />
          </button>
        )}
      </div>
      <div className="wortliste-toolbar">
        <div className="wortliste-filters">
          <label>
            Seviye
            <select
              value={choice.level}
              onChange={(e) =>
                choose({
                  ...choice,
                  level: e.target.value as WortlisteChoice["level"],
                })
              }
            >
              <option value="all">A1–B2 · Tümü</option>
              {wordLevels.map((level) => (
                <option key={level} value={level}>
                  {level}
                </option>
              ))}
            </select>
          </label>
          <label>
            Kelime türü
            <select
              value={choice.kind}
              onChange={(e) =>
                choose({
                  ...choice,
                  kind: e.target.value as WortlisteChoice["kind"],
                })
              }
            >
              <option value="all">Tümü</option>
              <option value="noun">İsimler</option>
              <option value="verb">Fiiller</option>
              <option value="other">Diğer kelimeler</option>
            </select>
          </label>
        </div>
        <div className="wortliste-playback">
          <label>
            <span className="sr-only">Kelime değiştirme süresi</span>
            <select
              aria-label="Kelime değiştirme süresi"
              value={seconds}
              onChange={(e) => setSeconds(Number(e.target.value))}
            >
              {[10, 15, 20, 30, 45, 60].map((n) => (
                <option key={n} value={n}>
                  {n} saniye
                </option>
              ))}
            </select>
          </label>
          <button
            className="button secondary"
            disabled={!id || queryPending}
            aria-pressed={playing}
            onClick={() => setPlaying((v) => !v)}
          >
            {playing ? (
              <Pause size={16} aria-hidden="true" />
            ) : (
              <Play size={16} aria-hidden="true" />
            )}
            {playing ? "Durdur" : "Otomatik"}
          </button>
        </div>
      </div>
      <section
        className="vocabulary-card"
        data-empty={!id || undefined}
        aria-label="Kelime kartı"
        tabIndex={0}
        onKeyDown={(e) => {
          if (
            !id ||
            queryPending ||
            e.target !== e.currentTarget ||
            e.altKey ||
            e.ctrlKey ||
            e.metaKey
          )
            return;
          if (e.key === "ArrowRight") {
            e.preventDefault();
            next();
          } else if (e.key === "ArrowLeft") {
            e.preventDefault();
            previous();
          } else if (e.key === " ") {
            e.preventDefault();
            setPlaying((v) => !v);
          }
        }}
      >
        {!id ? (
          <p role="status">
            {pool === "marked"
              ? marks.some((m) => m.marked)
                ? "Bu filtrelere uyan işaretli kelime yok."
                : "İşaretlediğin kelimeler burada görünecek."
              : choice.query?.trim()
                ? "Bu aramada kelime bulunamadı."
                : "Bu seçimde kelime bulunamadı."}
          </p>
        ) : !current ? (
          <div className="vocabulary-loading" aria-busy={!issue}>
            {issue ? (
              <>
                <p className="alert danger" role="alert">
                  {issue}
                </p>
                <button
                  className="button secondary"
                  onClick={() => {
                    setError(null);
                    setRetry((v) => v + 1);
                  }}
                >
                  <RotateCcw size={16} aria-hidden="true" />
                  Yeniden dene
                </button>
              </>
            ) : (
              <p role="status">Kelime hazırlanıyor…</p>
            )}
          </div>
        ) : (
          <>
            <div className="vocabulary-eyebrow">
              <span>{current.level}</span>
              <span>
                {current.kind === "noun"
                  ? "İsim"
                  : current.kind === "verb"
                    ? "Fiil"
                    : "Kelime / kalıp"}
              </span>
              <button
                type="button"
                className="button secondary vocabulary-mark"
                aria-label={
                  marks.find((m) => m.id === current.id)?.marked
                    ? "Kelimenin işaretini kaldır"
                    : "Kelimeyi işaretle"
                }
                aria-pressed={
                  marksReady
                    ? Boolean(marks.find((m) => m.id === current.id)?.marked)
                    : undefined
                }
                aria-busy={savingMark === current.id}
                disabled={!marksReady || savingMark !== null}
                onClick={() => void toggleMark()}
              >
                <Star
                  size={16}
                  aria-hidden="true"
                  fill={
                    marks.find((m) => m.id === current.id)?.marked
                      ? "currentColor"
                      : "none"
                  }
                />
                {marks.find((m) => m.id === current.id)?.marked
                  ? "İşaretli"
                  : "İşaretle"}
              </button>
            </div>
            <div
              className="vocabulary-heading"
              aria-live="polite"
              aria-atomic="true"
            >
              <h2 id="vocabulary-word" lang="de">
                {explanation?.noun && (
                  <span className="vocabulary-article">
                    {explanation.noun.article}{" "}
                  </span>
                )}
                {current.reflexive && !current.lemma.startsWith("sich ") && (
                  <span className="vocabulary-reflexive">sich </span>
                )}
                {current.lemma}
              </h2>
              <p className="vocabulary-meaning">{explanation?.meaningTr}</p>
            </div>
            {explanation?.noun && (
              <div className="vocabulary-grammar">
                <span className="vocabulary-grammar-label">Çoğul</span>
                <p lang={explanation.noun.plural ? "de" : "tr"}>
                  {explanation.noun.plural ??
                    (explanation.noun.number === "pluralOnly"
                      ? "Bu sözcük çoğul kullanılır."
                      : "Bu anlamda çoğul kullanılmaz.")}
                </p>
                {explanation.noun.noteTr && (
                  <p className="vocabulary-note">{explanation.noun.noteTr}</p>
                )}
              </div>
            )}
            {explanation?.verb && (
              <div className="vocabulary-grammar">
                <span className="vocabulary-grammar-label">
                  Bu anlamda kullanımı
                </span>
                <p className="vocabulary-pattern" lang="de">
                  {explanation.verb.patternDe}
                </p>
                <p className="vocabulary-note">{explanation.verb.noteTr}</p>
                <dl className="vocabulary-forms">
                  <div>
                    <dt>Präsens</dt>
                    <dd lang="de">{explanation.verb.thirdPerson}</dd>
                  </div>
                  <div>
                    <dt>Präteritum</dt>
                    <dd lang="de">{explanation.verb.past}</dd>
                  </div>
                  <div>
                    <dt>Perfekt</dt>
                    <dd lang="de">{explanation.verb.perfect}</dd>
                  </div>
                </dl>
                {explanation.verb.prepositions.length > 0 && (
                  <div className="vocabulary-prepositions">
                    {explanation.verb.prepositions.map((p, i) => (
                      <div key={i}>
                        <strong lang="de">
                          {p.preposition} + {p.case}
                        </strong>
                        <p lang="de">{p.patternDe}</p>
                        <p className="vocabulary-note">{p.meaningTr}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
            <p className="vocabulary-usage">{explanation?.usageTr}</p>
            <div className="vocabulary-example">
              <p lang="de">{explanation?.exampleDe}</p>
              <p>{explanation?.exampleTr}</p>
            </div>
            <WortlisteSpeech
              key={`${current.id}:${vocabularySpeechText(current)}:${explanation!.exampleDe}:${query}`}
              word={vocabularySpeechText(current)}
              example={explanation!.exampleDe}
              onBusyChange={setSpeechBusy}
              disabled={queryPending}
            />
            <a
              className="vocabulary-source text-link"
              href={current.source.url + "#page=" + current.source.page}
              target="_blank"
              rel="noopener noreferrer"
            >
              {current.source.title} · s. {current.source.page} ↗
            </a>
          </>
        )}
      </section>
      <div className="vocabulary-navigation">
        <button
          className="button secondary"
          disabled={!id || queryPending || deck.index === 0}
          onClick={previous}
        >
          <ArrowLeft size={17} aria-hidden="true" />
          Önceki
        </button>
        <span className="vocabulary-position">
          {id ? deck.index + 1 : 0} / {deck.ids.length}
          <small>
            {playing
              ? hidden
                ? "Sekme kapalıyken duraklatıldı"
                : "Otomatik akış açık"
              : "Kelime"}
          </small>
        </span>
        <button
          className="button"
          disabled={!id || queryPending}
          onClick={next}
        >
          Sonraki
          <ArrowRight size={17} aria-hidden="true" />
        </button>
      </div>
      <details className="vocabulary-sources">
        <summary>Kelime listesi</summary>
        <p>
          {wordLevels.map((level) => `${level}: ${counts[level]}`).join(" · ")}
        </p>
        <p>
          A1, A2 ve B1 kelimeleri Goethe kelime listelerinden; B2 seçkisi
          Goethe’nin B2 örnek sınavlarından gelir. Seviye, kelimenin alındığı
          listeyi ya da bağlamı gösterir. B2 seçkisi kapalı bir sınav kelime
          listesi değildir.
        </p>
      </details>
    </div>
  );
}
