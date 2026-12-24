import type { ErrorObject, ValidateFunction } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  asRecord,
  canonicalJson,
  compareText,
  resolvePointer,
} from "./values.js";
import type { RecordValue } from "./values.js";

const annotations = new Set([
  "$comment",
  "default",
  "deprecated",
  "description",
  "example",
  "examples",
  "summary",
  "title",
]);

const compareJson = (a: unknown, b: unknown): number =>
  compareText(JSON.stringify(a), JSON.stringify(b));

// Normalization walks schema positions explicitly. A property key, enum member, or
// const value may use the same spelling as an annotation without being one.
function normalizeNode(
  value: unknown,
  document: RecordValue,
  ancestors: Set<object>,
): unknown {
  if (typeof value === "boolean") {
    return value;
  }
  const node = asRecord(value, "schema");
  if (ancestors.has(node)) {
    throw new Error("recursive schema references are unsupported");
  }
  ancestors.add(node);
  try {
    if (Object.hasOwn(node, "$ref")) {
      const siblings = Object.keys(node).filter(
        (key) => key !== "$ref" && !annotations.has(key),
      );
      if (siblings.length > 0) {
        throw new Error(
          "schema references with validation siblings are unsupported",
        );
      }
      return normalizeNode(
        resolvePointer(document, node.$ref),
        document,
        ancestors,
      );
    }

    return Object.fromEntries(
      Object.keys(node)
        .sort()
        .filter((key) => !annotations.has(key))
        .map((key) => {
          const entry = node[key];
          switch (key) {
            case "properties": {
              const properties = asRecord(entry, "schema properties");
              return [
                key,
                Object.fromEntries(
                  Object.keys(properties)
                    .sort()
                    .map((name) => [
                      name,
                      normalizeNode(properties[name], document, ancestors),
                    ]),
                ),
              ];
            }
            case "items":
            case "additionalProperties":
              return [key, normalizeNode(entry, document, ancestors)];
            case "anyOf":
              if (!Array.isArray(entry)) {
                throw new Error("schema anyOf must be an array");
              }
              return [
                key,
                entry
                  .map((branch) => normalizeNode(branch, document, ancestors))
                  .sort(compareJson),
              ];
            case "pattern":
              if (typeof entry !== "string") {
                throw new Error("schema pattern must be a string");
              }
              return [key, entry];
            case "required":
            case "enum":
            case "type": {
              const normalized = canonicalJson(entry);
              return [
                key,
                Array.isArray(normalized)
                  ? normalized.sort(compareJson)
                  : normalized,
              ];
            }
            case "const":
              return [key, canonicalJson(entry)];
            default:
              throw new Error("unsupported schema keyword " + key);
          }
        }),
    );
  } finally {
    ancestors.delete(node);
  }
}

export function createSchemaCompiler() {
  const ajv = new Ajv2020({ allErrors: true, strict: false });
  const validators = new Map<string, ValidateFunction>();

  return (schema: unknown, document: RecordValue) => {
    const normalized = normalizeNode(schema, document, new Set());
    if (
      typeof normalized !== "boolean" &&
      (typeof normalized !== "object" || normalized === null)
    ) {
      throw new Error("invalid normalized schema");
    }
    const signature = JSON.stringify(normalized);
    let validator = validators.get(signature);
    if (validator === undefined) {
      validator = ajv.compile(normalized);
      validators.set(signature, validator);
    }
    return { signature, validator };
  };
}

export type CompileSchema = ReturnType<typeof createSchemaCompiler>;

export function describeValidationError(error: ErrorObject): string {
  const path = error.instancePath || "body";
  if (error.keyword === "required") {
    return (
      path +
      " is missing required property " +
      JSON.stringify(error.params.missingProperty)
    );
  }
  if (error.keyword === "additionalProperties") {
    return (
      path +
      " contains unsupported property " +
      JSON.stringify(error.params.additionalProperty)
    );
  }
  if (error.keyword === "enum") {
    return (
      path + " must be one of " + JSON.stringify(error.params.allowedValues)
    );
  }
  if (error.keyword === "const") {
    return path + " must equal " + JSON.stringify(error.params.allowedValue);
  }
  return path + " " + (error.message ?? "does not satisfy the schema");
}
