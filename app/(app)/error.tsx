"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <div className="card">
      <h1>Sayfa yüklenemedi</h1>
      <button className="button" onClick={reset}>
        Tekrar dene
      </button>
    </div>
  );
}
