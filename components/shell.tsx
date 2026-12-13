"use client";
import Link from "@/components/study-link";
import { usePathname, useRouter } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Image from "next/image";
import { useTheme } from "next-themes";
import * as Dialog from "@radix-ui/react-dialog";
import {
  BookOpen,
  CalendarDays,
  ChartNoAxesCombined,
  House,
  Menu,
  MessageCircle,
  Search,
  Settings,
  X,
  LogOut,
  PencilLine,
  NotebookPen,
  BookMarked,
  WholeWord,
  Shuffle,
} from "lucide-react";
import { post } from "@/lib/client-http";
import { TranslationDialog } from "@/components/translation";
import { siteName } from "@/lib/site-brand";
import { foldedSearch } from "@/lib/r19/text";
import { activateOfflineScope, clearDeviceStudy } from "@/lib/offline-study";
import { beginDraftSession, endDraftSession } from "@/lib/local-drafts";
import { announceSignOut, listenForSignOut } from "@/lib/session-events";
import {
  searchHref,
  groupSearchHits,
  searchCoverageNotice,
  type SearchHit,
  type SearchPayload,
} from "@/lib/r19/unified-search-types";
type SearchOption = {
  value: string;
  label: string;
  excerpt?: string;
  continued?: boolean;
};
const links = [
  ["/", "Ana sayfa", House],
  ["/today", "Bugün", CalendarDays],
  ["/curriculum", "Ders", BookOpen],
  ["/practice", "Alıştırmalar", PencilLine],
  ["/tutor", "Öğretmen", MessageCircle],
  ["/errors", "Yanıtlar", NotebookPen],
  ["/notes", "Notlarım", BookMarked],
  ["/words", "Kelimeler", WholeWord],
  ["/wortliste", "Wortliste", Shuffle],
  ["/progress", "İlerleme", ChartNoAxesCombined],
  ["/settings", "Ayarlar", Settings],
] as const;
const subscribeToHydration = () => () => {};
export function Brand({ linked = true }: { linked?: boolean }) {
  const logo = (
    <span className="brand-wordmark" aria-hidden="true">
      <Image
        className="brand-logo brand-logo-light"
        src="/logo-deutscher-kater.png"
        alt=""
        width={1254}
        height={1254}
        sizes={linked ? "96px" : "(max-width: 650px) 72px, 120px"}
        loading={linked ? undefined : "eager"}
      />
      <Image
        className="brand-logo brand-logo-dark"
        src="/logo-deutscher-kater-dark.png"
        alt=""
        width={1254}
        height={1254}
        sizes={linked ? "96px" : "(max-width: 650px) 72px, 120px"}
        loading={linked ? undefined : "eager"}
      />
    </span>
  );
  return linked ? (
    <Link className="brand" href="/" aria-label={siteName + " ana sayfa"}>
      {logo}
    </Link>
  ) : (
    <div className="brand" role="img" aria-label={siteName}>
      {logo}
    </div>
  );
}
export function Shell({
  children,
  scope,
  accountName,
}: {
  children: React.ReactNode;
  scope: string;
  accountName: string;
}) {
  const sessionClosing = useRef(false);
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    beginDraftSession();
    void activateOfflineScope(scope).catch(() => {});
    return listenForSignOut(() => {
      if (sessionClosing.current) return;
      sessionClosing.current = true;
      setLeaving(true);
      endDraftSession();
      document.querySelectorAll("audio").forEach((audio) => audio.pause());
      void clearDeviceStudy()
        .catch(() => {})
        .finally(() => window.location.replace("/login"));
    });
  }, [scope]);
  const path = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const hydrated = useSyncExternalStore(
    subscribeToHydration,
    () => true,
    () => false,
  );
  const searchTrigger = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState(false);
  const [search, setSearch] = useState(false);
  const [query, setQuery] = useState("");
  const [searchSelection, setSearchSelection] = useState("");
  const searchField = useRef<HTMLInputElement>(null);
  const searchListId = useId();
  const [searchHits, setSearchHits] = useState<SearchHit[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchFailed, setSearchFailed] = useState(false);
  const [searchCoverage, setSearchCoverage] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        setSearch((v) => !v);
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!search) return;
    const controller = new AbortController();
    const needle = query.trim();
    const timer = window.setTimeout(
      async () => {
        setSearchLoading(true);
        try {
          const response = await fetch(
            needle.length >= 2
              ? `/api/search?q=${encodeURIComponent(needle)}&quick=1`
              : "/api/catalog",
            { signal: controller.signal },
          );
          const result = await response.json();
          if (!response.ok)
            throw new Error(result.error ?? "Konu araması yüklenemedi.");
          if (!controller.signal.aborted) {
            setSearchFailed(false);
            setSearchCoverage(
              needle.length >= 2
                ? searchCoverageNotice((result as SearchPayload).unavailable)
                : "",
            );
            setSearchHits(
              needle.length >= 2
                ? (result as SearchPayload).hits
                : Array.isArray(result)
                  ? result.map((t) => ({
                      kind: "book",
                      key: "book:" + t.topic_code,
                      title: t.title,
                      excerpt: "",
                      href: "/learn/" + t.topic_code,
                    }))
                  : [],
            );
          }
        } catch {
          if (!controller.signal.aborted) {
            setSearchFailed(true);
            setSearchCoverage("");
          }
        } finally {
          if (!controller.signal.aborted) setSearchLoading(false);
        }
      },
      needle ? 220 : 0,
    );
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [search, query]);
  const selectSearchResult = (value: string) => {
    if (value.startsWith("page:")) {
      setSearch(false);
      router.push(value.slice("page:".length));
    } else if (value.startsWith("result:")) {
      setSearch(false);
      const hit = searchHits.find(
        (h) => h.key === value.slice("result:".length),
      );
      if (hit) router.push(hit.href);
    }
  };
  const needle = foldedSearch(query.trim());
  const pages: SearchOption[] = [
    ...links,
    ["/compare", "Karşılaştırmalar", BookOpen] as const,
  ]
    .filter(([, label]) => !needle || foldedSearch(label).includes(needle))
    .map(([href, label]) => ({
      value: `page:${href}`,
      label,
      excerpt: undefined as string | undefined,
    }));
  const resultGroups = (
    [
      ["book", "Ders"],
      ["note", "Notlar ve yer imleri"],
      ["word", "Kelimeler"],
      ["conversation", "Konuşmalar"],
    ] as const
  ).map(([kind, label]) => {
    const hits = searchHits
      .filter(
        (h) =>
          h.kind === kind &&
          (query.trim().length !== 1 || foldedSearch(h.title).includes(needle)),
      )
      .slice(0, needle ? 20 : 12);
    const items: SearchOption[] =
      kind === "book"
        ? groupSearchHits(hits).flatMap((group) =>
            group.hits.map((h, index) => ({
              value: "result:" + h.key,
              label: h.title,
              excerpt: h.excerpt,
              continued: index > 0,
            })),
          )
        : hits.map((h) => ({
            value: "result:" + h.key,
            label: h.title,
            excerpt: h.excerpt,
          }));
    return { label, items };
  });
  const matches = [...pages, ...resultGroups.flatMap((g) => g.items)];
  const current = matches.findIndex((match) => match.value === searchSelection);
  const selected = matches[current] ?? matches[0];
  const optionId = (value: string) =>
    searchListId + "-" + matches.findIndex((match) => match.value === value);
  const navigation = (
    <nav aria-label="Ana gezinme">
      {links.map(([href, label, Icon]) => (
        <Link
          className="nav-link"
          key={href}
          href={href}
          onClick={() => setMenu(false)}
          aria-current={
            path === href ||
            (href !== "/" && path.startsWith(href + "/")) ||
            (href === "/curriculum" &&
              (path.startsWith("/learn/") || path.startsWith("/masterbook/")))
              ? "page"
              : undefined
          }
        >
          <Icon size={18} aria-hidden />
          {label}
        </Link>
      ))}
    </nav>
  );
  const footer = (
    <div className="sidebar-footer">
      <p className="sidebar-account">{accountName}</p>
      <button
        className="nav-link sidebar-logout"
        disabled={leaving}
        onClick={async () => {
          if (sessionClosing.current) return;
          sessionClosing.current = true;
          setLeaving(true);
          try {
            await post("/api/auth/logout", {});
            endDraftSession();
            announceSignOut();
            await clearDeviceStudy().catch(() => {});
            window.location.replace("/login");
          } catch (e) {
            sessionClosing.current = false;
            setLeaving(false);
            setNotice((e as Error).message);
          }
        }}
      >
        <LogOut size={16} aria-hidden />
        {leaving ? "Çıkış yapılıyor…" : "Oturumu kapat"}
      </button>
    </div>
  );
  return (
    <>
      <a href="#main" className="skip">
        İçeriğe geç
      </a>
      <div className="app-shell">
        <aside className="sidebar">
          <Brand />
          {navigation}
          {footer}
        </aside>
        <div className="workspace">
          <header className="topbar">
            <div className="topbar-leading row">
              <div className="mobile-only">
                <Dialog.Root open={menu} onOpenChange={setMenu}>
                  <Dialog.Trigger asChild>
                    <button className="button quiet" aria-label="Menüyü aç">
                      <Menu size={20} />
                    </button>
                  </Dialog.Trigger>
                  <Dialog.Portal>
                    <Dialog.Overlay className="dialog-overlay" />
                    <Dialog.Content className="dialog-content drawer">
                      <Dialog.Title className="sr-only">Gezinme</Dialog.Title>
                      <Dialog.Description className="sr-only">
                        Çalışma alanı sayfaları
                      </Dialog.Description>
                      <Brand />
                      {navigation}
                      {footer}
                      <Dialog.Close
                        className="dialog-close"
                        aria-label="Menüyü kapat"
                      >
                        <X size={20} />
                      </Dialog.Close>
                    </Dialog.Content>
                  </Dialog.Portal>
                </Dialog.Root>
              </div>
              <button
                className="search-button row"
                aria-label="Aramayı aç"
                ref={searchTrigger}
                onClick={() => setSearch(true)}
              >
                <Search size={16} aria-hidden />
                <span className="desktop-only">Ara</span>
                <kbd className="desktop-only" aria-hidden="true">
                  ⌘ K
                </kbd>
              </button>
            </div>
            <div className="topbar-tools row">
              <TranslationDialog />
              <select
                aria-label="Görünüm teması"
                value={hydrated ? (theme ?? "dark") : "dark"}
                onChange={(e) => setTheme(e.target.value)}
              >
                <option value="dark">Koyu</option>
                <option value="light">Açık</option>
                <option value="system">Sistem</option>
              </select>
            </div>
          </header>
          <main id="main" className="content">
            {children}
          </main>
        </div>
      </div>
      <Dialog.Root open={search} onOpenChange={setSearch}>
        <Dialog.Portal>
          <Dialog.Overlay className="dialog-overlay" />
          <Dialog.Content
            className="dialog-content command"
            onOpenAutoFocus={(event) => {
              event.preventDefault();
              searchField.current?.focus();
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              searchTrigger.current?.focus();
            }}
          >
            <Dialog.Title>Ara</Dialog.Title>
            <Dialog.Description className="sr-only">
              Ders, not, kelime ve konuşmalarında ara.
            </Dialog.Description>
            <div className="command-search">
              <input
                ref={searchField}
                className="command-input"
                type="text"
                role="combobox"
                aria-label="Ders ve kayıtlarında ara"
                aria-autocomplete="list"
                aria-expanded={matches.length > 0}
                aria-controls={matches.length ? searchListId : undefined}
                aria-activedescendant={
                  current >= 0 ? optionId(searchSelection) : undefined
                }
                autoComplete="off"
                spellCheck={false}
                value={query}
                maxLength={100}
                placeholder="Ders, not, kelime veya konuşma"
                onChange={(event) => {
                  setQuery(event.target.value);
                  setSearchSelection("");
                  setSearchHits([]);
                  setSearchFailed(false);
                  setSearchCoverage("");
                  setSearchLoading(true);
                }}
                onKeyDown={(event) => {
                  if (event.nativeEvent.isComposing) return;
                  if (event.key === "Enter" && selected) {
                    event.preventDefault();
                    selectSearchResult(selected.value);
                  } else if (
                    matches.length &&
                    (event.key === "ArrowDown" || event.key === "ArrowUp")
                  ) {
                    event.preventDefault();
                    const next =
                      event.key === "ArrowDown"
                        ? (current + 1) % matches.length
                        : current <= 0
                          ? matches.length - 1
                          : current - 1;
                    const value = matches[next]?.value;
                    if (!value) return;
                    setSearchSelection(value);
                    document
                      .getElementById(optionId(value))
                      ?.scrollIntoView({ block: "nearest" });
                  }
                }}
              />
              <button
                className="command-search-submit"
                type="button"
                aria-label="Ara"
                title="Ara"
                disabled={!selected}
                onClick={() => selected && selectSearchResult(selected.value)}
              >
                <Search size={18} aria-hidden="true" />
              </button>
            </div>
            {matches.length ? (
              <div
                className="command-results"
                role="listbox"
                id={searchListId}
                aria-label="Arama sonuçları"
              >
                {(
                  [
                    ["Sayfalar", pages],
                    ...resultGroups.map((g) => [g.label, g.items] as const),
                  ] as const
                ).map(
                  ([label, items]) =>
                    items.length > 0 && (
                      <div key={label} role="group" aria-label={label}>
                        <div className="command-group-heading" aria-hidden>
                          {label}
                        </div>
                        {items.map(
                          ({ value, label: title, excerpt, continued }) => (
                            <div
                              key={value}
                              className={
                                "command-option" +
                                (continued ? " command-passage-option" : "")
                              }
                              id={optionId(value)}
                              role="option"
                              aria-selected={selected?.value === value}
                              aria-label={
                                continued
                                  ? title +
                                    ". " +
                                    (excerpt || "İlgili metni aç")
                                  : undefined
                              }
                              onPointerMove={() => setSearchSelection(value)}
                              onMouseDown={(event) => event.preventDefault()}
                              onClick={() => selectSearchResult(value)}
                            >
                              {!continued && title}
                              {excerpt && (
                                <small className="r19-command-excerpt">
                                  {excerpt}
                                </small>
                              )}
                            </div>
                          ),
                        )}
                      </div>
                    ),
                )}
              </div>
            ) : (
              <p className="command-status" role="status">
                {searchLoading
                  ? "Aranıyor…"
                  : searchFailed
                    ? "Arama şu anda kullanılamıyor."
                    : searchCoverage || "Sonuç bulunamadı."}
              </p>
            )}
            {matches.length > 0 &&
              (searchLoading || searchFailed || searchCoverage) && (
                <p className="command-status" role="status">
                  {searchLoading
                    ? "Aranıyor…"
                    : searchFailed
                      ? "Arama şu anda kullanılamıyor."
                      : searchCoverage}
                </p>
              )}
            {query.trim().length >= 2 && (
              <Link
                className="text-link command-more"
                href={searchHref(query.trim())}
                onClick={() => setSearch(false)}
              >
                Bütün sonuçları aç →
              </Link>
            )}
            <Dialog.Close className="dialog-close" aria-label="Aramayı kapat">
              <X size={18} />
            </Dialog.Close>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {notice && (
        <div role="alert" className="toast" onClick={() => setNotice("")}>
          {notice}
        </div>
      )}
    </>
  );
}
