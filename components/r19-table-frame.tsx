"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { type ReactNode, useEffect, useRef, useState } from "react";

export function R19TableFrame({ children }: { children: ReactNode }) {
  const frame = useRef<HTMLDivElement>(null);
  const [edges, setEdges] = useState({ before: false, after: false });

  useEffect(() => {
    const node = frame.current;
    if (!node) return;
    const sync = () => {
      const before = node.scrollLeft > 2;
      const after = node.scrollWidth - node.clientWidth - node.scrollLeft > 2;
      setEdges((previous) =>
        previous.before === before && previous.after === after
          ? previous
          : { before, after },
      );
    };
    const resize = new ResizeObserver(sync);
    resize.observe(node);
    if (node.firstElementChild) resize.observe(node.firstElementChild);
    node.addEventListener("scroll", sync, { passive: true });
    sync();
    return () => {
      resize.disconnect();
      node.removeEventListener("scroll", sync);
    };
  }, []);

  return (
    <div className="r19-table-shell">
      <div
        className="r19-table"
        ref={frame}
        tabIndex={edges.before || edges.after ? 0 : undefined}
        role="region"
        aria-label={
          edges.before || edges.after ? "Kaydırılabilir tablo" : "Ders tablosu"
        }
      >
        <table>{children}</table>
      </div>
      {edges.before && (
        <span
          aria-hidden="true"
          className="r19-table-edge r19-table-edge-before"
        >
          <ChevronLeft size={16} />
        </span>
      )}
      {edges.after && (
        <span
          aria-hidden="true"
          className="r19-table-edge r19-table-edge-after"
        >
          <ChevronRight size={16} />
        </span>
      )}
    </div>
  );
}
