import type { R19AttemptOutcome } from "@/lib/r19/attempt-outcome";
import { Markdown } from "./markdown";

export function R19AttemptFeedback({ result }: { result: R19AttemptOutcome }) {
  return (
    <div className="r19-activity-feedback">
      {"isCorrect" in result ? (
        <>
          <h3>{result.isCorrect ? "Doğru" : "Bu seçenek doğru değil"}</h3>
          {result.explanationTr && <Markdown>{result.explanationTr}</Markdown>}
          {!result.countsTowardPractice && (
            <p className="muted">Bu soru alıştırma ilerlemesine eklenmez.</p>
          )}
        </>
      ) : result.pending ? (
        <p>{result.message ?? "Yanıtın kaydedildi; yorum hazırlanıyor."}</p>
      ) : result.feedback ? (
        <>
          <Markdown>{result.feedback.summaryTr}</Markdown>
          {!!result.feedback.strengthsTr.length && (
            <ul>
              {result.feedback.strengthsTr.map((text, index) => (
                <li key={index}>{text}</li>
              ))}
            </ul>
          )}
          {result.feedback.correctedText && (
            <>
              <h3>Cümlenin düzenlenmiş hâli</h3>
              <p lang="de">{result.feedback.correctedText}</p>
            </>
          )}
          {result.feedback.errors.map((issue, index) => (
            <div className="example" key={index}>
              <p>
                <span lang="de">{issue.excerpt}</span> →{" "}
                <span lang="de">{issue.correctedForm}</span>
              </p>
              <p>{issue.explanationTr}</p>
            </div>
          ))}
          {!!result.feedback.suggestionsTr.length && (
            <ul>
              {result.feedback.suggestionsTr.map((text, index) => (
                <li key={index}>{text}</li>
              ))}
            </ul>
          )}
        </>
      ) : null}
    </div>
  );
}
