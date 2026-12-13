"use client";

import { useId, useRef, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Check, ChevronDown, Search, X } from "lucide-react";
import { foldedSearch } from "@/lib/r19/text";
import type { R19Catalog } from "@/lib/r19/types";

const all = "all";
type Option = { code: string; title: string; deTitle?: string };

export function TopicPicker({
  catalog,
  value,
  onChange,
  disabled,
}: {
  catalog: R19Catalog;
  value: string;
  onChange: (value: string) => void;
  disabled: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeCode, setActiveCode] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const listId = useId();
  const currentCode = value || all;
  const selected = catalog.topics.find((item) => item.code === value);
  const terms = foldedSearch(query).split(/\s+/u).filter(Boolean);
  const matches = (values: string[]) => {
    const text = foldedSearch(values.join(" "));
    return terms.every((term) => text.includes(term));
  };
  const allOption: Option = { code: all, title: "Tüm konular" };
  const showAll = matches([allOption.code, allOption.title]);
  const groups = catalog.chapters
    .map((chapter) => ({
      id: chapter.id,
      title: chapter.title,
      options: catalog.topics
        .filter(
          (topic) =>
            topic.chapter_id === chapter.id &&
            matches([
              topic.code,
              topic.title,
              topic.de_title,
              chapter.title,
              chapter.de_title,
              "Bölüm " + String(chapter.order).padStart(2, "0"),
            ]),
        )
        .map((topic) => ({
          code: topic.code,
          title: topic.title,
          deTitle: topic.de_title,
        })),
    }))
    .filter((group) => group.options.length);
  const options = [
    ...(showAll ? [allOption] : []),
    ...groups.flatMap((group) => group.options),
  ];
  const active = options.find((option) => option.code === activeCode);
  const optionId = (code: string) => listId + "-" + code;
  const choose = (code: string) => {
    onChange(code === all ? "" : code);
    setOpen(false);
  };

  const renderOption = (item: Option) => (
    <div
      key={item.code}
      className="command-option"
      id={optionId(item.code)}
      role="option"
      aria-selected={active?.code === item.code}
      onPointerMove={() => setActiveCode(item.code)}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => choose(item.code)}
    >
      <span>
        {item.title}
        {item.deTitle && <small lang="de">{item.deTitle}</small>}
        {item.code === currentCode && (
          <span className="sr-only"> · Geçerli konu</span>
        )}
      </span>
      {item.code === currentCode && <Check size={16} aria-hidden />}
    </div>
  );

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setQuery("");
          setActiveCode(currentCode);
        }
        setOpen(next);
      }}
    >
      <div className="topic-picker-field">
        <span>Konu</span>
        <Dialog.Trigger
          className="topic-picker-trigger"
          disabled={disabled}
          aria-label={"Konu seç: " + (selected?.title ?? "Tüm konular")}
        >
          <span>{selected?.title ?? "Tüm konular"}</span>
          <ChevronDown size={16} aria-hidden />
        </Dialog.Trigger>
      </div>
      <Dialog.Portal>
        <Dialog.Overlay className="dialog-overlay" />
        <Dialog.Content
          className="dialog-content command topic-picker-dialog"
          onOpenAutoFocus={(event) => {
            event.preventDefault();
            input.current?.focus();
            document
              .getElementById(optionId(currentCode))
              ?.scrollIntoView({ block: "nearest" });
          }}
        >
          <div className="topic-picker-heading">
            <Dialog.Title>Konu seç</Dialog.Title>
            <Dialog.Close
              className="translate-close"
              aria-label="Konu seçiciyi kapat"
            >
              <X size={18} aria-hidden />
            </Dialog.Close>
          </div>
          <Dialog.Description className="sr-only">
            Ders adları ve bölümler arasında ara.
          </Dialog.Description>
          <div className="command-search topic-picker-search">
            <Search size={17} aria-hidden />
            <input
              ref={input}
              className="command-input"
              type="text"
              role="combobox"
              aria-label="Konu ara"
              aria-autocomplete="list"
              aria-expanded={options.length > 0}
              aria-controls={options.length ? listId : undefined}
              aria-activedescendant={active ? optionId(active.code) : undefined}
              autoComplete="off"
              spellCheck={false}
              placeholder="Konu ara"
              value={query}
              maxLength={120}
              onChange={(event) => {
                setQuery(event.target.value);
                setActiveCode("");
              }}
              onKeyDown={(event) => {
                if (event.nativeEvent.isComposing || !options.length) return;
                if (event.key === "Enter") {
                  event.preventDefault();
                  const next = active ?? options[0];
                  if (next) choose(next.code);
                } else if (
                  event.key === "ArrowDown" ||
                  event.key === "ArrowUp"
                ) {
                  event.preventDefault();
                  const index = options.findIndex(
                    (option) => option.code === activeCode,
                  );
                  const next =
                    event.key === "ArrowDown"
                      ? (index + 1) % options.length
                      : index <= 0
                        ? options.length - 1
                        : index - 1;
                  const item = options[next];
                  if (item) {
                    setActiveCode(item.code);
                    document
                      .getElementById(optionId(item.code))
                      ?.scrollIntoView({ block: "nearest" });
                  }
                }
              }}
            />
          </div>
          {options.length ? (
            <div
              className="command-results"
              role="listbox"
              id={listId}
              aria-label="Ders konuları"
            >
              {showAll && renderOption(allOption)}
              {groups.map((group) => (
                <div key={group.id} role="group" aria-label={group.title}>
                  <div className="command-group-heading" aria-hidden>
                    {group.title}
                  </div>
                  {group.options.map(renderOption)}
                </div>
              ))}
            </div>
          ) : null}
          <p
            className={options.length ? "sr-only" : "command-status"}
            role="status"
          >
            {options.length ? "" : "Sonuç bulunamadı."}
          </p>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
