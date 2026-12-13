"use client";
export function DraftSyncNotice({
  draft,
  disabled = false,
}: {
  disabled?: boolean;
  draft: {
    cloudConflict?: { text: string | null; revision: number };
    localOnly: boolean;
    hasDraft: boolean;
    keepLocal: () => void;
    useRemote: () => void;
  };
}) {
  if (draft.cloudConflict)
    return (
      <div className="draft-sync-conflict" role="status">
        <p>
          {draft.cloudConflict.text === null
            ? "Diğer cihazda bu taslak temizlenmiş. Buradaki metnin korunuyor."
            : "Diğer cihazda farklı bir taslak var. Buradaki metnin korunuyor."}
        </p>
        {draft.cloudConflict.text !== null && (
          <details>
            <summary>Diğer cihazdaki metin</summary>
            <p className="preserve-lines">{draft.cloudConflict.text}</p>
          </details>
        )}
        <div className="row">
          <button
            type="button"
            className="button secondary"
            disabled={disabled}
            onClick={draft.keepLocal}
          >
            Buradaki taslağı kullan
          </button>
          <button
            type="button"
            className="button quiet"
            disabled={disabled}
            onClick={draft.useRemote}
          >
            {draft.cloudConflict.text === null
              ? "Taslağı temizle"
              : "Diğer taslağı getir"}
          </button>
        </div>
      </div>
    );
  return draft.hasDraft && draft.localOnly ? (
    <p className="muted draft-local-note" role="status">
      Taslak bu cihazda saklandı. Bağlantı kurulduğunda eşitlenebilir.
    </p>
  ) : null;
}
