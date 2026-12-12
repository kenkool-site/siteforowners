export interface SafeChatHref {
  href: string;
  external: boolean;
}

export type ChatInlineNode =
  | { type: "text"; text: string }
  | { type: "break" }
  | { type: "bold"; children: ChatInlineNode[] }
  | { type: "italic"; children: ChatInlineNode[] }
  | { type: "link"; href: string; external: boolean; children: ChatInlineNode[] };

export type ChatBlockNode =
  | { type: "paragraph"; children: ChatInlineNode[] }
  | { type: "list"; ordered: boolean; items: ChatInlineNode[][] };

const MAX_DEPTH = 8;

/** https, mailto, and tel only. Anything else stays plain text. */
export function safeChatHref(raw: string): SafeChatHref | null {
  const trimmed = raw.trim();
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      if (url.protocol !== "https:" || url.username || url.password) return null;
      return { href: url.toString(), external: true };
    } catch {
      return null;
    }
  }
  if (/^mailto:/i.test(trimmed)) {
    const address = trimmed.slice("mailto:".length).split("?")[0] ?? "";
    if (!/^[^\s<>"]+@[^\s<>"]+\.[^\s<>"]+$/.test(address)) return null;
    return { href: trimmed, external: false };
  }
  if (/^tel:/i.test(trimmed)) {
    const number = trimmed.slice("tel:".length).trim();
    if (!/^\+?[0-9().\-\s]{7,24}$/.test(number)) return null;
    const compact = number.replace(/[^\d+]/g, "");
    if (compact.replace(/\D/g, "").length < 7) return null;
    return { href: `tel:${compact}`, external: false };
  }
  return null;
}

export function parseChatMarkdown(source: string, options?: { streaming?: boolean }): ChatBlockNode[] {
  const prepared = prepareSource(source, options?.streaming === true);
  if (!prepared.trim()) return [];
  return parseBlocks(prepared);
}

function prepareSource(source: string, streaming: boolean): string {
  let text = source.replace(/\r\n/g, "\n");
  if (streaming) {
    text = hideIncompleteLink(text);
    text = stripDanglingMarker(text);
  }
  return text;
}

function hideIncompleteLink(source: string): string {
  return source
    .replace(/\[[^\]\n]{0,120}$/, "")
    .replace(/\[[^\]\n]+\]\([^)\s]*$/, (match) => match.match(/^\[([^\]]+)\]/)?.[1] ?? "");
}

function stripDanglingMarker(source: string): string {
  const marker = source.match(/\*{1,2}$/)?.[0];
  if (!marker) return source;
  const body = source.slice(0, -marker.length);
  const state = emphasisState(body);
  if (marker === "**") return state.boldOpen ? source : body;
  if (state.boldOpen || !state.italicOpen) return body;
  return source;
}

function emphasisState(source: string): { boldOpen: boolean; italicOpen: boolean } {
  let boldOpen = false;
  let italicOpen = false;
  for (let index = 0; index < source.length; index += 1) {
    if (source.startsWith("**", index)) {
      boldOpen = !boldOpen;
      index += 1;
      continue;
    }
    if (source[index] === "*") italicOpen = !italicOpen;
  }
  return { boldOpen, italicOpen };
}

function parseBlocks(source: string): ChatBlockNode[] {
  const blocks: ChatBlockNode[] = [];
  let paragraph: string[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;

  const flushParagraph = () => {
    if (paragraph.length === 0) return;
    const text = paragraph.join("\n").trim();
    paragraph = [];
    if (!text) return;
    blocks.push({ type: "paragraph", children: parseInline(text, 0) });
  };
  const flushList = () => {
    if (!list) return;
    blocks.push({
      type: "list",
      ordered: list.ordered,
      items: list.items.map((item) => parseInline(item.trim(), 0)),
    });
    list = null;
  };

  for (const line of source.split("\n")) {
    const numbered = /^(?:\s*)\d{1,2}[.)]\s+(.+)$/.exec(line);
    const bullet = /^(?:\s*)[-*]\s+(.+)$/.exec(line);
    if (numbered || bullet) {
      flushParagraph();
      const ordered = Boolean(numbered);
      const item = (numbered?.[1] ?? bullet?.[1] ?? "").trim();
      if (list && list.ordered !== ordered) flushList();
      if (!list) list = { ordered, items: [] };
      list.items.push(item);
      continue;
    }
    if (!line.trim()) {
      flushParagraph();
      flushList();
      continue;
    }
    flushList();
    paragraph.push(line);
  }
  flushParagraph();
  flushList();
  return blocks;
}

function parseInline(source: string, depth: number): ChatInlineNode[] {
  if (depth > MAX_DEPTH) return [{ type: "text", text: source }];
  const nodes: ChatInlineNode[] = [];
  let text = "";
  const flush = () => {
    if (!text) return;
    nodes.push({ type: "text", text });
    text = "";
  };

  for (let index = 0; index < source.length;) {
    if (source[index] === "\n") {
      flush();
      nodes.push({ type: "break" });
      index += 1;
      continue;
    }

    const link = readLink(source, index, depth);
    if (link) {
      flush();
      nodes.push(...link.nodes);
      index = link.next;
      continue;
    }

    const auto = readAutolink(source, index);
    if (auto) {
      flush();
      nodes.push(auto.node);
      index = auto.next;
      continue;
    }

    const emphasis = readEmphasis(source, index, depth);
    if (emphasis) {
      flush();
      nodes.push(emphasis.node);
      index = emphasis.next;
      continue;
    }

    text += source[index];
    index += 1;
  }
  flush();
  return nodes;
}

function readLink(
  source: string,
  start: number,
  depth: number,
): { nodes: ChatInlineNode[]; next: number } | null {
  if (source[start] !== "[") return null;
  const labelEnd = source.indexOf("]", start + 1);
  if (labelEnd <= start + 1 || source[labelEnd + 1] !== "(") return null;
  const hrefEnd = source.indexOf(")", labelEnd + 2);
  if (hrefEnd === -1) return null;
  const label = source.slice(start + 1, labelEnd);
  const rawHref = source.slice(labelEnd + 2, hrefEnd).trim();
  if (!label.trim() || label.includes("\n") || rawHref.includes("\n") || /\s/.test(rawHref)) return null;
  const children = parseInline(label, depth + 1);
  const safe = safeChatHref(rawHref);
  if (!safe) return { nodes: children, next: hrefEnd + 1 };
  return {
    nodes: [{
      type: "link",
      href: safe.href,
      external: safe.external,
      children,
    }],
    next: hrefEnd + 1,
  };
}

function readAutolink(source: string, start: number): { node: ChatInlineNode; next: number } | null {
  const previous = source[start - 1];
  if (previous && /[\w/[\](]/.test(previous)) return null;
  const match = /^(?:https:\/\/|mailto:|tel:)/i.exec(source.slice(start));
  if (!match) return null;
  let end = start + match[0].length;
  while (end < source.length && !/\s/.test(source[end] ?? "")) end += 1;
  const raw = source.slice(start, end).replace(/[*),.;:!?]+$/g, "").replace(/\*+$/g, "");
  const safe = safeChatHref(raw);
  if (!safe) return null;
  const label = raw;
  return {
    node: {
      type: "link",
      href: safe.href,
      external: safe.external,
      children: [{ type: "text", text: label }],
    },
    next: start + raw.length,
  };
}

function readEmphasis(
  source: string,
  start: number,
  depth: number,
): { node: ChatInlineNode; next: number } | null {
  const marker: "**" | "*" | null = source.startsWith("**", start) ? "**" : source[start] === "*" ? "*" : null;
  if (!marker || !canOpen(source, start, marker)) return null;
  const contentStart = start + marker.length;
  const closer = findCloser(source, contentStart, marker);
  const contentEnd = closer === -1 ? source.length : closer;
  const inner = source.slice(contentStart, contentEnd);
  if (!inner.trim()) return null;
  return {
    node: {
      type: marker === "**" ? "bold" : "italic",
      children: parseInline(inner, depth + 1),
    },
    next: closer === -1 ? source.length : closer + marker.length,
  };
}

function canOpen(source: string, index: number, marker: "**" | "*"): boolean {
  const previous = source[index - 1];
  const next = source[index + marker.length];
  if (!next || /\s/.test(next)) return false;
  if (isWord(previous) && isWord(next)) return false;
  return true;
}

function canClose(source: string, index: number, marker: "**" | "*"): boolean {
  const previous = source[index - 1];
  const next = source[index + marker.length];
  if (!previous || /\s/.test(previous)) return false;
  if (isWord(previous) && isWord(next)) return false;
  return true;
}

function findCloser(source: string, from: number, marker: "**" | "*"): number {
  for (let index = from; index < source.length; index += 1) {
    if (marker === "*" && source.startsWith("**", index)) {
      index += 1;
      continue;
    }
    if (source.startsWith(marker, index) && canClose(source, index, marker)) return index;
  }
  return -1;
}

function isWord(char: string | undefined): boolean {
  return !!char && /[0-9A-Za-z\u00C0-\u024F]/.test(char);
}
