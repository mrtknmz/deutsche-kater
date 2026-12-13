import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { Objective } from "@/lib/db/types";
export const stateLabels = {
  OPEN: "Açık",
  OPEN_WITH_REVIEW: "Kısa tekrar",
  LOCKED: "Ön koşullu",
  MASTERED: "Ustalaşıldı",
};
export function PageHeading({
  eyebrow,
  title,
  children,
  visuallyHidden = false,
}: {
  eyebrow?: string;
  title: string;
  children?: React.ReactNode;
  visuallyHidden?: boolean;
}) {
  if (visuallyHidden) return <h1 className="sr-only">{title}</h1>;
  return (
    <header className="page-heading">
      {eyebrow && <div className="eyebrow">{eyebrow}</div>}
      <h1>{title}</h1>
      {children && <p>{children}</p>}
    </header>
  );
}
export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return <div className={`card ${className}`}>{children}</div>;
}
export function Empty({ children }: { children: React.ReactNode }) {
  return <p className="empty">{children}</p>;
}
export function Status({ value }: { value: Objective["unlock_state"] }) {
  return (
    <span
      className={`badge ${value === "MASTERED" || value === "OPEN" ? "active" : ""}`}
    >
      {stateLabels[value]}
    </span>
  );
}
export function ObjectiveList({
  items,
}: {
  items: { topic_code: string; title: string }[];
}) {
  return (
    <ul className="list">
      {items.map((o) => (
        <li key={o.topic_code}>
          <Link href={`/learn/${o.topic_code}`}>
            <span>
              <small>{o.topic_code}</small>
              <br />
              {o.title}
            </span>
            <ArrowUpRight size={18} aria-hidden />
          </Link>
        </li>
      ))}
    </ul>
  );
}
export function Progress({
  value,
  max = 100,
  label,
}: {
  value: number;
  max?: number;
  label: string;
}) {
  return (
    <progress className="progress" value={value} max={max} aria-label={label} />
  );
}
export function DateText({ value }: { value: string | null }) {
  return (
    <>
      {value
        ? new Intl.DateTimeFormat("tr-TR", {
            dateStyle: "medium",
            timeZone: "Europe/Istanbul",
          }).format(new Date(value))
        : "Henüz yok"}
    </>
  );
}
