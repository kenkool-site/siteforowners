export interface ChatSsePayload {
  delta?: string;
  done?: boolean;
  error?: string;
}

const encoder = new TextEncoder();

export function encodeSseEvent(payload: ChatSsePayload): Uint8Array {
  return encoder.encode(`data: ${JSON.stringify(payload)}\n\n`);
}

export function parseSseBlock(block: string): ChatSsePayload | null {
  const line = block
    .split("\n")
    .map((part) => part.trim())
    .find((part) => part.startsWith("data:"));
  if (!line) return null;
  try {
    const value = JSON.parse(line.slice(5).trim()) as unknown;
    if (!value || typeof value !== "object") return null;
    const record = value as Record<string, unknown>;
    const payload: ChatSsePayload = {};
    if (typeof record.delta === "string") payload.delta = record.delta;
    if (record.done === true) payload.done = true;
    if (typeof record.error === "string") payload.error = record.error;
    if (!payload.delta && !payload.done && !payload.error) return null;
    return payload;
  } catch {
    return null;
  }
}

/** Split a growing SSE buffer on blank lines. `rest` is the incomplete tail. */
export function consumeSseBuffer(buffer: string): { events: ChatSsePayload[]; rest: string } {
  const parts = buffer.split("\n\n");
  const rest = parts.pop() ?? "";
  const events: ChatSsePayload[] = [];
  for (const part of parts) {
    const parsed = parseSseBlock(part);
    if (parsed) events.push(parsed);
  }
  return { events, rest };
}
