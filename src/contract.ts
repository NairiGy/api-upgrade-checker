import { readFile } from "node:fs/promises";
import type { ValidateFunction } from "ajv";
import { parse } from "yaml";
import { describeValidationError } from "./schemas.js";
import type { CompileSchema } from "./schemas.js";
import {
  asRecord,
  compareText,
  errorMessage,
  resolvePointer,
} from "./values.js";
import type { RecordValue } from "./values.js";

const methods = new Set([
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
]);
const templateSegment = /^\{[^{}]+\}$/u;

type BodyContract =
  | { kind: "none" }
  | {
      kind: "json";
      required: boolean;
      signature: string;
      validator: ValidateFunction;
    }
  | { kind: "unsupported"; reason: string; required: boolean | undefined };

export interface Operation {
  key: string;
  body: BodyContract;
}

interface Route {
  template: string;
  segments: string[];
  operations: Map<string, Operation>;
}

export interface Contract {
  routes: Map<string, Route>;
  templates: Route[];
  operations: Map<string, Operation>;
}

export interface Fixture {
  name: string;
  method: string;
  path: string;
  hasBody: boolean;
  body: unknown;
}

export type Evaluation =
  | { status: "pass"; operation: string }
  | { status: "fail" | "incomplete"; reason: string; operation?: string };

function selectBody(
  document: RecordValue,
  operation: RecordValue,
  compile: CompileSchema,
): BodyContract {
  if (!Object.hasOwn(operation, "requestBody")) {
    return { kind: "none" };
  }
  let requiredForMissingBody: boolean | undefined;
  try {
    let requestBody = asRecord(operation.requestBody, "requestBody");
    const references = new Set<RecordValue>();
    while (Object.hasOwn(requestBody, "$ref")) {
      if (references.has(requestBody)) {
        throw new Error("recursive request body references are unsupported");
      }
      references.add(requestBody);
      requestBody = asRecord(
        resolvePointer(document, requestBody.$ref),
        "referenced requestBody",
      );
    }
    const required = requestBody.required ?? false;
    if (typeof required !== "boolean" || requestBody.required === null) {
      throw new Error("requestBody.required must be a boolean");
    }
    const content = asRecord(requestBody.content, "requestBody.content");
    if (!Object.hasOwn(content, "application/json")) {
      throw new Error(
        "unsupported request body media type; expected application/json",
      );
    }
    const media = asRecord(
      content["application/json"],
      "application/json content",
    );
    requiredForMissingBody = required;
    const schema = Object.hasOwn(media, "schema") ? media.schema : true;
    return { kind: "json", required, ...compile(schema, document) };
  } catch (error) {
    return {
      kind: "unsupported",
      reason: errorMessage(error),
      required: requiredForMissingBody,
    };
  }
}

export async function readContract(
  file: string,
  compile: CompileSchema,
): Promise<Contract> {
  const parsed: unknown = parse(await readFile(file, "utf8"));
  const document = asRecord(parsed, file);
  if (
    typeof document.openapi !== "string" ||
    !/^3\.1\.\d+$/u.test(document.openapi)
  ) {
    throw new Error(file + " must declare an OpenAPI 3.1 version");
  }
  const info = asRecord(document.info, file + " info");
  if (typeof info.title !== "string" || typeof info.version !== "string") {
    throw new Error(file + " info.title and info.version must be strings");
  }
  const sections = ["paths", "components", "webhooks"].filter((section) =>
    Object.hasOwn(document, section),
  );
  if (sections.length === 0) {
    throw new Error(file + " must contain paths, components, or webhooks");
  }
  let paths: RecordValue = {};
  for (const section of sections) {
    const value = asRecord(document[section], file + " " + section);
    if (section === "paths") {
      paths = value;
    }
  }
  if (
    Object.hasOwn(document, "jsonSchemaDialect") &&
    document.jsonSchemaDialect !==
      "https://spec.openapis.org/oas/3.1/dialect/base" &&
    document.jsonSchemaDialect !==
      "https://json-schema.org/draft/2020-12/schema"
  ) {
    throw new Error(file + " declares an unsupported schema dialect");
  }
  const routes = new Map<string, Route>();
  const templates: Route[] = [];
  const operations = new Map<string, Operation>();
  const templateShapes = new Map<string, string>();

  for (const path of Object.keys(paths).sort()) {
    if (path.startsWith("x-")) {
      continue;
    }
    if (!path.startsWith("/") || /[?#]/u.test(path)) {
      throw new Error(file + " contains an invalid OpenAPI path " + path);
    }
    const segments = path.split("/");
    if (
      segments.some(
        (segment) => /[{}]/u.test(segment) && !templateSegment.test(segment),
      )
    ) {
      throw new Error(
        file + " contains an unsupported partial path template " + path,
      );
    }
    const pathItem = asRecord(paths[path], "path item " + path);
    if (Object.hasOwn(pathItem, "$ref")) {
      throw new Error(
        file + " contains an unsupported Path Item reference at " + path,
      );
    }
    const route: Route = { template: path, segments, operations: new Map() };

    for (const [method, definition] of Object.entries(pathItem)) {
      if (!methods.has(method)) {
        continue;
      }
      const key = method.toUpperCase() + " " + path;
      const operation = {
        key,
        body: selectBody(document, asRecord(definition, key), compile),
      };
      route.operations.set(method.toUpperCase(), operation);
      operations.set(key, operation);
    }
    if (segments.some((segment) => templateSegment.test(segment))) {
      const shape = segments
        .map((segment) => (templateSegment.test(segment) ? "{}" : segment))
        .join("/");
      const other = templateShapes.get(shape);
      if (other !== undefined) {
        throw new Error(
          file + " defines identical route templates " + other + " and " + path,
        );
      }
      templateShapes.set(shape, path);
      templates.push(route);
    } else {
      routes.set(path, route);
    }
  }

  return { routes, templates, operations };
}

export function evaluate(contract: Contract, fixture: Fixture): Evaluation {
  let route = contract.routes.get(fixture.path);
  if (route === undefined) {
    const segments = fixture.path.split("/");
    const matches = contract.templates.filter(
      (candidate) =>
        candidate.segments.length === segments.length &&
        candidate.segments.every((segment, index) =>
          templateSegment.test(segment)
            ? segments[index] !== ""
            : segment === segments[index],
        ),
    );
    if (matches.length > 1) {
      return {
        status: "incomplete",
        reason:
          "ambiguous route " +
          fixture.path +
          " matches " +
          matches
            .map((match) => match.template)
            .sort()
            .join(", "),
      };
    }
    route = matches[0];
  }

  const operation = route?.operations.get(fixture.method);
  if (operation === undefined) {
    return {
      status: "fail",
      reason: "operation is missing from this contract",
    };
  }

  const body = operation.body;
  if (body.kind === "none") {
    return fixture.hasBody
      ? {
          status: "fail",
          operation: operation.key,
          reason: "unexpected request body",
        }
      : { status: "pass", operation: operation.key };
  }
  if (!fixture.hasBody && body.required !== undefined) {
    return body.required
      ? {
          status: "fail",
          operation: operation.key,
          reason: "missing required request body",
        }
      : { status: "pass", operation: operation.key };
  }
  if (body.kind === "unsupported") {
    return {
      status: "incomplete",
      operation: operation.key,
      reason: body.reason,
    };
  }
  if (body.validator(fixture.body)) {
    return { status: "pass", operation: operation.key };
  }
  const reasons = (body.validator.errors ?? [])
    .map(describeValidationError)
    .sort(compareText);
  return {
    status: "fail",
    operation: operation.key,
    reason: reasons.join("; ") || "invalid body",
  };
}

export function bodySignature(body: BodyContract): string | undefined {
  switch (body.kind) {
    case "none":
      return "none";
    case "unsupported":
      return undefined;
    case "json":
      return JSON.stringify([body.required, body.signature]);
  }
}
