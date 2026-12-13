import Link from "next/link";
export default function NotFound() {
  return (
    <main className="content">
      <h1>Sayfa bulunamadı.</h1>
      <Link className="button" href="/curriculum">
        Derse dön
      </Link>
    </main>
  );
}
