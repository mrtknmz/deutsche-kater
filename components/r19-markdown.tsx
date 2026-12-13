import Link from "@/components/study-link";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { R19TableFrame } from "./r19-table-frame";

export function R19Markdown({
  markdown,
  anchors = {},
}: {
  markdown: string;
  anchors?: Record<string, string>;
}) {
  return (
    <ReactMarkdown
      skipHtml
      remarkPlugins={[remarkGfm]}
      components={{
        table({ children }) {
          return <R19TableFrame>{children}</R19TableFrame>;
        },
        th({ children, align }) {
          return (
            <th
              scope="col"
              style={{
                textAlign:
                  align === "right" || align === "center" ? align : "left",
              }}
            >
              {children}
            </th>
          );
        },
        td({ children, align }) {
          return (
            <td
              style={{
                textAlign:
                  align === "right" || align === "center" ? align : "left",
              }}
            >
              {children}
            </td>
          );
        },
        a({ href, children }) {
          const code = href?.startsWith("#")
            ? anchors[href.slice(1)]
            : undefined;
          return code ? (
            <Link href={`/learn/${code}${href}`}>{children}</Link>
          ) : (
            <a href={href}>{children}</a>
          );
        },
      }}
    >
      {markdown}
    </ReactMarkdown>
  );
}
