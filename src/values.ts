export type RecordValue = Record<string, unknown>;

export function isRecord(value: unknown): value is RecordValue {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function asRecord(value: unknown, label: string): RecordValue {
  if (!isRecord(value)) {
    throw new Error(label + " must be an object");
  }
  return value;
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function compareText(a: string, b: string): number {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
}

// This function preserves arbitrary JSON keys, including data named like schema annotations.
export function canonicalJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(canonicalJson);
  }
  if (isRecord(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, canonicalJson(value[key])]),
    );
  }
  return value;
}

export function resolvePointer(root: RecordValue, ref: unknown): unknown {
  if (typeof ref !== "string" || !ref.startsWith("#/")) {
    throw new Error("only local JSON Pointer references are supported");
  }
  const pointer = decodeURIComponent(ref.slice(2));
  let current: unknown = root;
  for (const encoded of pointer.split("/")) {
    if (/~(?:[^01]|$)/u.test(encoded)) {
      throw new Error("invalid JSON Pointer escape in " + ref);
    }
    const key = encoded.replaceAll("~1", "/").replaceAll("~0", "~");
    if (
      (!isRecord(current) && !Array.isArray(current)) ||
      !Object.hasOwn(current, key)
    ) {
      throw new Error("unresolved reference " + ref);
    }
    current = (current as RecordValue)[key];
  }
  return current;
}
