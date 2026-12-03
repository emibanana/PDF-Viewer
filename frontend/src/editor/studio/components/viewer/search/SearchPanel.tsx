import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";
import { Popover } from "@mantine/core";
import { Icon, type IconName } from "@editor/ui/Icon";
import { ActionIcon } from "@editor/ui/ActionIcon";
import { Checkbox } from "@editor/ui/Checkbox";
import type { SearchMode } from "@editor/services/search/searchQuery";
import type { SearchHit, SourceResult } from "@editor/services/search/searchRunner";
import {
  cancelSearch,
  clearSearch,
  setHitsChecked,
  setSearchOptions,
  setSearchQuery,
  setSearchScope,
  toggleHitChecked,
  toggleSourceCollapsed,
  useSearchState,
  type SearchScope,
} from "@editor/services/search/searchStore";
import { commitRedactions, type TextMarkupKind } from "@editor/services/markups/markupController";
import { combinePatterns, SEARCH_PATTERNS, type PatternId } from "@editor/services/search/searchPatterns";
import { useRedaction, useRedactionMode } from "@editor/contexts/RedactionContext";
import { REFOCUS_SEARCH_EVENT } from "@editor/utils/readerNavStore";
import { useSearchActions } from "@editor/components/viewer/search/useSearchActions";
import "@editor/components/viewer/search/SearchPanel.css";

const MODES: SearchMode[] = ["text", "wildcard", "regex", "boolean"];
const SCOPES: SearchScope[] = ["file", "open", "folder"];
const BULK: { kind: TextMarkupKind; icon: IconName }[] = [
  { kind: "highlight", icon: "highlighter" },
  { kind: "underline", icon: "underline" },
  { kind: "strikeout", icon: "strikethrough" },
  { kind: "redact", icon: "square" },
];

function pagesOf(hits: SearchHit[]): [number, SearchHit[]][] {
  const byPage = new Map<number, SearchHit[]>();
  for (const hit of hits) byPage.set(hit.pageIndex, [...(byPage.get(hit.pageIndex) ?? []), hit]);
  return [...byPage].sort((a, b) => a[0] - b[0]);
}

interface ResultTreeProps {
  results: SourceResult[];
  checked: ReadonlySet<string>;
  collapsed: ReadonlySet<string>;
  activeHitId: string | null;
  onJump: (hitId: string) => void;
}

function ResultTree({ results, checked, collapsed, activeHitId, onJump }: ResultTreeProps) {
  const { t } = useTranslation();
  return (
    <ul className="search-panel__tree" role="tree">
      {results
        .filter((result) => result.hits.length > 0 || result.error)
        .map((result) => {
          const folded = collapsed.has(result.key);
          const ids = result.hits.map((hit) => hit.id);
          const tickedCount = ids.filter((id) => checked.has(id)).length;
          return (
            <li key={result.key} role="treeitem" aria-expanded={!folded}>
              <div className="search-panel__file">
                <ActionIcon
                  variant="tertiary"
                  accent="neutral"
                  size="sm"
                  onClick={() => toggleSourceCollapsed(result.key)}
                  aria-label={folded ? t("searchPanel.expand", "Expand") : t("searchPanel.collapse", "Collapse")}
                >
                  <Icon name={folded ? "chevron-right" : "chevron-down"} size="0.95rem" />
                </ActionIcon>
                <Checkbox
                  checked={ids.length > 0 && tickedCount === ids.length}
                  indeterminate={tickedCount > 0 && tickedCount < ids.length}
                  disabled={ids.length === 0}
                  onChange={(event) => setHitsChecked(ids, event.target.checked)}
                  aria-label={t("searchPanel.checkFile", "Select every hit in {{name}}", { name: result.name })}
                />
                <span className="search-panel__file-name" title={result.name}>
                  {result.name}
                </span>
                <span className="search-panel__count">{result.hits.length}</span>
              </div>
              {result.error && <p className="search-panel__error">{result.error}</p>}
              {!folded &&
                pagesOf(result.hits).map(([pageIndex, hits]) => (
                  <div key={pageIndex} className="search-panel__page">
                    <div className="search-panel__page-title">
                      {t("searchPanel.page", "Page {{page}}", { page: pageIndex + 1 })}
                    </div>
                    {hits.map((hit) => (
                      <div
                        key={hit.id}
                        className="search-panel__hit"
                        data-active={hit.id === activeHitId || undefined}
                        role="treeitem"
                      >
                        <Checkbox
                          checked={checked.has(hit.id)}
                          onChange={() => toggleHitChecked(hit.id)}
                          aria-label={t("searchPanel.checkHit", "Select this hit")}
                        />
                        <button type="button" className="search-panel__snippet" onClick={() => onJump(hit.id)}>
                          {hit.before}
                          <mark>{hit.match}</mark>
                          {hit.after}
                        </button>
                      </div>
                    ))}
                  </div>
                ))}
            </li>
          );
        })}
    </ul>
  );
}

function PatternPicker({ onPick }: { onPick: (ids: PatternId[]) => void }) {
  const { t } = useTranslation();
  const query = useSearchState((current) => current.query);
  const [ids, setIds] = useState<PatternId[]>([]);
  const active = ids.length > 0 && combinePatterns(ids) === query;
  const toggle = (id: PatternId) => {
    const base = active ? ids : [];
    const next = base.includes(id) ? base.filter((other) => other !== id) : [...base, id];
    setIds(next);
    onPick(next);
  };
  const title = t("searchPanel.patterns", "Find sensitive data");
  return (
    <Popover position="bottom-end" shadow="md" withinPortal>
      <Popover.Target>
        <ActionIcon
          variant="tertiary"
          accent={active ? "brand" : "neutral"}
          size="sm"
          aria-label={title}
          title={title}
          data-testid="search-patterns"
        >
          <Icon name="shield-check" size="1rem" />
        </ActionIcon>
      </Popover.Target>
      <Popover.Dropdown>
        <div className="search-panel__patterns" data-testid="search-patterns-panel">
          {SEARCH_PATTERNS.map((pattern) => (
            <Checkbox
              key={pattern.id}
              checked={active && ids.includes(pattern.id)}
              onChange={() => toggle(pattern.id)}
              label={t(`searchPanel.patternNames.${pattern.id}`, pattern.label)}
            />
          ))}
        </div>
      </Popover.Dropdown>
    </Popover>
  );
}

export function SearchPanel() {
  const { t } = useTranslation();
  const state = useSearchState((current) => current);
  const { search, jumpToHit, markChecked, canSearchFolder, activeFileId } = useSearchActions();
  const { setRedactionsApplied } = useRedaction();
  const { pendingCount } = useRedactionMode();
  const [notice, setNotice] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const refocus = () => {
      inputRef.current?.focus();
      inputRef.current?.select();
    };
    window.addEventListener(REFOCUS_SEARCH_EVENT, refocus);
    return () => window.removeEventListener(REFOCUS_SEARCH_EVENT, refocus);
  }, []);

  const totals = useMemo(() => {
    const hits = state.results.reduce((sum, result) => sum + result.hits.length, 0);
    const files = state.results.filter((result) => result.hits.length > 0).length;
    const noText = state.results.reduce((sum, result) => sum + result.pagesWithoutText, 0);
    return { hits, files, noText };
  }, [state.results]);

  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Enter") {
      setNotice(null);
      void search();
    } else if (event.key === "Escape") {
      cancelSearch();
    }
  };

  const pickPatterns = (ids: PatternId[]) => {
    setNotice(null);
    setSearchOptions({ mode: "regex", matchCase: true, wholeWord: false });
    setSearchQuery(combinePatterns(ids));
    if (ids.length > 0) void search();
    else clearSearch();
  };

  const applyRedactions = async () => {
    setApplying(true);
    const done = await commitRedactions();
    setApplying(false);
    if (done) setRedactionsApplied(true);
    setNotice(
      done
        ? t("searchPanel.redactionsApplied", "Redactions applied. Save the file to keep them.")
        : t("searchPanel.redactionsFailed", "The redactions could not be applied."),
    );
  };

  const applyBulk = (kind: TextMarkupKind) => {
    const { added, skipped } = markChecked(kind);
    setNotice(
      skipped > 0
        ? t("searchPanel.markedSkipped", "Marked {{added}} hits. {{skipped}} are in other files: open a file to mark its hits.", {
            added,
            skipped,
          })
        : t("searchPanel.marked", "Marked {{added}} hits.", { added }),
    );
  };

  const optionButton = (pressed: boolean, label: string, icon: IconName, onClick: () => void) => (
    <ActionIcon
      variant="tertiary"
      accent={pressed ? "brand" : "neutral"}
      size="sm"
      aria-pressed={pressed}
      aria-label={label}
      title={label}
      onClick={onClick}
    >
      <Icon name={icon} size="1rem" />
    </ActionIcon>
  );

  const hasQuery = state.query.trim().length > 0;

  return (
    <div className="search-panel" data-testid="search-panel">
      <div className="search-panel__query">
        <Icon name="search" size="1rem" />
        <input
          ref={inputRef}
          type="search"
          className="search-panel__input"
          value={state.query}
          placeholder={t("searchPanel.placeholder", "Search")}
          aria-label={t("searchPanel.placeholder", "Search")}
          autoFocus
          onChange={(event) => setSearchQuery(event.target.value)}
          onKeyDown={onKeyDown}
          data-testid="search-input"
        />
        <PatternPicker onPick={pickPatterns} />
        {optionButton(state.options.matchCase, t("searchPanel.matchCase", "Match case"), "case-sensitive", () =>
          setSearchOptions({ matchCase: !state.options.matchCase }),
        )}
        {optionButton(state.options.wholeWord, t("searchPanel.wholeWord", "Whole word"), "whole-word", () =>
          setSearchOptions({ wholeWord: !state.options.wholeWord }),
        )}
      </div>

      <div className="search-panel__row">
        <label className="search-panel__field">
          <span>{t("searchPanel.mode", "Match")}</span>
          <select value={state.options.mode} onChange={(event) => setSearchOptions({ mode: event.target.value as SearchMode })}>
            {MODES.map((mode) => (
              <option key={mode} value={mode}>
                {t(`searchPanel.modes.${mode}`, { text: "Text", wildcard: "Wildcards (* ?)", regex: "Regex", boolean: "AND, OR, NOT" }[mode])}
              </option>
            ))}
          </select>
        </label>
        <label className="search-panel__field">
          <span>{t("searchPanel.scope", "In")}</span>
          <select value={state.scope} onChange={(event) => setSearchScope(event.target.value as SearchScope)}>
            {SCOPES.map((scope) => (
              <option key={scope} value={scope} disabled={scope === "folder" && !canSearchFolder}>
                {t(`searchPanel.scopes.${scope}`, { file: "This file", open: "All open files", folder: "This file's folder" }[scope])}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="search-panel__actions">
        <button
          type="button"
          className="search-panel__run"
          disabled={!hasQuery || (state.scope === "file" && !activeFileId)}
          onClick={() => {
            setNotice(null);
            void search();
          }}
        >
          {state.status === "searching" ? t("searchPanel.searching", "Searching…") : t("searchPanel.run", "Search")}
        </button>
        {state.status === "searching" && (
          <button type="button" className="search-panel__link" onClick={cancelSearch}>
            {t("searchPanel.stop", "Stop")}
          </button>
        )}
        {state.status !== "idle" && state.status !== "searching" && (
          <button type="button" className="search-panel__link" onClick={clearSearch}>
            {t("searchPanel.clear", "Clear")}
          </button>
        )}
      </div>

      {state.status === "invalid" && (
        <p className="search-panel__error" role="alert">
          {t("searchPanel.invalid", "That search is not valid for this match type.")}
        </p>
      )}
      {(state.status === "done" || state.status === "searching") && (
        <p className="search-panel__summary" aria-live="polite">
          {totals.hits === 0 && state.status === "done"
            ? t("searchPanel.none", "No results.")
            : t("searchPanel.summary", "{{hits}} hits in {{files}} files", { hits: totals.hits, files: totals.files })}
        </p>
      )}
      {totals.noText > 0 && (
        <p className="search-panel__hint">
          {t("searchPanel.noText", "{{count}} pages have no text and cannot be searched.", { count: totals.noText })}
        </p>
      )}

      {state.checked.size > 0 && (
        <div className="search-panel__bulk" role="toolbar" aria-label={t("searchPanel.bulk", "Mark selected hits")}>
          <span className="search-panel__bulk-count">
            {t("searchPanel.selected", "{{count}} selected", { count: state.checked.size })}
          </span>
          {BULK.map(({ kind, icon }) => (
            <ActionIcon
              key={kind}
              variant="tertiary"
              accent="neutral"
              size="sm"
              onClick={() => applyBulk(kind)}
              aria-label={t(`searchPanel.bulkKinds.${kind}`, { highlight: "Highlight", underline: "Underline", strikeout: "Strike out", redact: "Redact" }[kind])}
              title={t(`searchPanel.bulkKinds.${kind}`, { highlight: "Highlight", underline: "Underline", strikeout: "Strike out", redact: "Redact" }[kind])}
              data-testid={`search-bulk-${kind}`}
            >
              <Icon name={icon} size="1rem" />
            </ActionIcon>
          ))}
          <button
            type="button"
            className="search-panel__link"
            onClick={() =>
              setHitsChecked(
                [...state.checked],
                false,
              )
            }
          >
            {t("searchPanel.deselect", "Deselect")}
          </button>
        </div>
      )}
      {pendingCount > 0 && (
        <button
          type="button"
          className="search-panel__apply"
          disabled={applying}
          onClick={() => void applyRedactions()}
          data-testid="search-apply-redactions"
        >
          {t("searchPanel.applyRedactions", "Apply {{count}} redactions", { count: pendingCount })}
        </button>
      )}
      {notice && <p className="search-panel__hint">{notice}</p>}

      <div className="search-panel__results">
        <ResultTree
          results={state.results}
          checked={state.checked}
          collapsed={state.collapsed}
          activeHitId={state.activeHitId}
          onJump={(hitId) => void jumpToHit(hitId)}
        />
      </div>
    </div>
  );
}
