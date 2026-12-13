export default function Loading() {
  return (
    <div className="stack" role="status" aria-label="İçerik yükleniyor">
      <div className="skeleton" />
      <div className="grid2">
        <div className="skeleton" />
        <div className="skeleton" />
      </div>
    </div>
  );
}
