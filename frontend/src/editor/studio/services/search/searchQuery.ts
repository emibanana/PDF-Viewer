export type SearchMode = "text" | "wildcard" | "regex" | "boolean";

export interface SearchOptions {
  mode: SearchMode;
  matchCase: boolean;
  wholeWord: boolean;
}

/** A half-open character range inside one page's text. */
export interface TextRange {
  start: number;
  end: number;
}

export type PageMatcher = (pageText: string) => TextRange[];

export type CompiledQuery = { ok: true; match: PageMatcher } | { ok: false; error: "empty" | "invalid" };

const MAX_MATCHES_PER_PAGE = 500;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function wildcardToSource(pattern: string): string {
  let source = "";
  for (const char of pattern) {
    if (char === "*") source += "\\S*";
    else if (char === "?") source += "\\S";
    else source += escapeRegExp(char);
  }
  return source;
}

function withWordBounds(source: string, wholeWord: boolean): string {
  return wholeWord ? `(?<![\\p{L}\\p{N}_])(?:${source})(?![\\p{L}\\p{N}_])` : source;
}

function rangesOf(regex: RegExp, text: string): TextRange[] {
  const found: TextRange[] = [];
  regex.lastIndex = 0;
  for (let hit = regex.exec(text); hit !== null; hit = regex.exec(text)) {
    if (hit[0].length === 0) {
      regex.lastIndex++;
      continue;
    }
    found.push({ start: hit.index, end: hit.index + hit[0].length });
    if (found.length >= MAX_MATCHES_PER_PAGE) break;
  }
  return found;
}

function buildRegex(source: string, options: SearchOptions): RegExp | null {
  try {
    return new RegExp(withWordBounds(source, options.wholeWord), options.matchCase ? "gu" : "giu");
  } catch {
    return null;
  }
}

interface BooleanTerm {
  source: string;
  negated: boolean;
}

/**
 * Splits `a AND "b c" NOT d OR e` into OR-groups of AND-terms. OR binds loosest and NOT applies
 * to the next term only. Adjacent words are ANDed. Returns null for an unterminated quote.
 */
function parseBoolean(query: string): BooleanTerm[][] | null {
  const tokens: { text: string; phrase: boolean }[] = [];
  const pattern = /"([^"]*)"|"([^"]*)$|(\S+)/g;
  for (let part = pattern.exec(query); part !== null; part = pattern.exec(query)) {
    if (part[1] === undefined && part[2] !== undefined) return null;
    if (part[1] !== undefined) tokens.push({ text: part[1], phrase: true });
    else tokens.push({ text: part[3], phrase: false });
  }
  const groups: BooleanTerm[][] = [[]];
  let negate = false;
  for (const token of tokens) {
    if (!token.phrase && token.text === "OR") {
      groups.push([]);
      negate = false;
    } else if (!token.phrase && token.text === "AND") {
      continue;
    } else if (!token.phrase && token.text === "NOT") {
      negate = !negate;
    } else {
      if (token.text.length > 0) {
        groups[groups.length - 1].push({
          source: token.phrase ? escapeRegExp(token.text) : wildcardToSource(token.text),
          negated: negate,
        });
      }
      negate = false;
    }
  }
  return groups.filter((group) => group.length > 0);
}

/** Sorts and joins overlapping ranges, so two terms never double-mark a word. */
export function mergeRanges(ranges: TextRange[]): TextRange[] {
  const sorted = [...ranges].sort((a, b) => a.start - b.start || b.end - a.end);
  const merged: TextRange[] = [];
  for (const range of sorted) {
    const last = merged[merged.length - 1];
    if (last && range.start < last.end) last.end = Math.max(last.end, range.end);
    else merged.push({ ...range });
  }
  return merged.slice(0, MAX_MATCHES_PER_PAGE);
}

function compileBoolean(query: string, options: SearchOptions): CompiledQuery {
  const groups = parseBoolean(query);
  if (!groups) return { ok: false, error: "invalid" };
  if (groups.length === 0) return { ok: false, error: "empty" };
  const compiled = groups.map((group) =>
    group.map((term) => ({ negated: term.negated, regex: buildRegex(term.source, options) })),
  );
  if (compiled.some((group) => group.some((term) => term.regex === null))) return { ok: false, error: "invalid" };
  if (compiled.some((group) => group.every((term) => term.negated))) return { ok: false, error: "invalid" };
  return {
    ok: true,
    match(pageText) {
      const ranges: TextRange[] = [];
      for (const group of compiled) {
        const perTerm = group.map((term) => ({
          negated: term.negated,
          hits: rangesOf(term.regex as RegExp, pageText),
        }));
        const satisfied = perTerm.every((term) => (term.negated ? term.hits.length === 0 : term.hits.length > 0));
        if (!satisfied) continue;
        for (const term of perTerm) if (!term.negated) ranges.push(...term.hits);
      }
      return mergeRanges(ranges);
    },
  };
}

/**
 * Turns the query box text into a matcher over one page's text. A bad regex or boolean query
 * is reported as `invalid` so the panel can say so instead of showing no hits.
 */
export function compileQuery(query: string, options: SearchOptions): CompiledQuery {
  const trimmed = query.trim();
  if (trimmed.length === 0) return { ok: false, error: "empty" };
  if (options.mode === "boolean") return compileBoolean(trimmed, options);
  const source =
    options.mode === "regex" ? trimmed : options.mode === "wildcard" ? wildcardToSource(trimmed) : escapeRegExp(trimmed);
  const regex = buildRegex(source, options);
  if (!regex) return { ok: false, error: "invalid" };
  return { ok: true, match: (pageText) => rangesOf(regex, pageText) };
}
