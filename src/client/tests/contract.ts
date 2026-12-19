// Checks a response body against docs/api/openapi.yaml (constitution Principle VIII), so the MSW handlers cannot drift
// from the contract the server is tested against. Paths are relative to the API base, e.g. `/admin/users/u1/role`.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Ajv } from "ajv";
import { parse } from "yaml";

// Vitest runs from src/client; the contract is two levels up (import.meta.url is not a file URL under jsdom).
const SPEC_PATH = resolve(process.cwd(), "../../docs/api/openapi.yaml");

interface Operation {
  responses?: Record<string, { $ref?: string; content?: Record<string, { schema?: unknown }> }>;
}
interface Spec {
  paths: Record<string, Record<string, Operation>>;
  components: { schemas: unknown } & Record<string, unknown>;
}

/** OpenAPI 3.0 `nullable` becomes `anyOf [schema, null]` (Ajv wants `type` next to `nullable`; the contract uses `allOf`). */
function rewriteNullable(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(rewriteNullable);
  if (node === null || typeof node !== "object") return node;
  const copy: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(node as Record<string, unknown>)) copy[k] = rewriteNullable(v);
  if (copy.nullable === true) {
    delete copy.nullable;
    return { anyOf: [copy, { type: "null" }] };
  }
  return copy;
}

const doc = parse(readFileSync(SPEC_PATH, "utf8")) as Spec;
const schemaPaths: Record<string, unknown> = {};
for (const [path, item] of Object.entries(doc.paths)) schemaPaths[path] = rewriteNullable(item);
const schemaDoc = { ...doc, components: { ...doc.components, schemas: rewriteNullable(doc.components.schemas) }, paths: schemaPaths };

const ajv = new Ajv({ strict: false, allErrors: true, validateFormats: false });
ajv.addSchema(schemaDoc, "openapi");

const escapePointer = (s: string) => s.replace(/~/g, "~0").replace(/\//g, "~1");

function templateMatcher(template: string): RegExp {
  return new RegExp(
    "^" + template.split(/(\{[^}]+\})/).map((p) => (p.startsWith("{") ? "[^/]+" : p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))).join("") + "$",
  );
}
const matchers = Object.keys(doc.paths).map((template) => ({ template, re: templateMatcher(template) }));

function responseSchemaPointer(method: string, path: string, status: number): string | { error: string } {
  const clean = path.split("?")[0].replace(/^\/api\/v1/, "").replace(/\/+$/, "") || "/";
  const hit = matchers.find((m) => m.re.test(clean));
  if (!hit) return { error: `No path in openapi.yaml matches ${clean}` };
  const op = doc.paths[hit.template][method.toLowerCase()];
  if (!op) return { error: `${method} ${hit.template} is not defined in openapi.yaml` };
  let response = op.responses?.[String(status)];
  let base = `#/paths/${escapePointer(hit.template)}/${method.toLowerCase()}/responses/${status}`;
  if (!response) return { error: `${method} ${hit.template} does not document status ${status}` };
  if (response.$ref) {
    base = response.$ref;
    response = response.$ref.replace(/^#\//, "").split("/").reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], doc) as typeof response;
  }
  if (!response?.content?.["application/json"]?.schema) return { error: `${method} ${hit.template} ${status} documents no JSON body` };
  return `${base}/content/application~1json/schema`;
}

/**
 * Throws when a response body does not match the documented schema for that operation and status, or when the
 * operation or status is not documented.
 */
export function assertMatchesContract(method: string, path: string, status: number, body: unknown): void {
  const pointer = responseSchemaPointer(method, path, status);
  if (typeof pointer !== "string") throw new Error(pointer.error);
  const validate = ajv.compile({ $ref: `openapi${pointer}` });
  if (!validate(body)) {
    const first = validate.errors?.[0];
    throw new Error(
      `${method} ${path} ${status} does not match openapi.yaml: ${first?.instancePath || "(root)"} ${first?.message}. Body: ${JSON.stringify(body).slice(0, 300)}`,
    );
  }
}
