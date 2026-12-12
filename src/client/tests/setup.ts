import "@testing-library/jest-dom/vitest";
import { transferableAbortController } from "node:util";
import { cleanup, configure } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, beforeEach, vi } from "vitest";
import { server } from "@/mocks/node";
import { resetMockDb } from "@/mocks/db/store";
import { TOKEN_STORAGE_KEY } from "@/libs/token-store";
import { LOCALE_COOKIE } from "@/i18n/config";
import { SESSION_HINT_COOKIE } from "@/libs/session-hint";
import {
  getMockPathname,
  getMockSearchParams,
  mockRouter,
  resetMockNavigation,
} from "./navigation-mock";

// Node 26 exposes a process-global localStorage that can shadow jsdom's storage on window.
// Supply per-window Storage objects when that leaves them unavailable in Vitest.
if (typeof window !== "undefined" && !window.localStorage) {
  const createStorage = (): Storage => {
    const values = new Map<string, string>();
    return {
      get length() { return values.size; },
      clear: () => values.clear(),
      getItem: (key) => values.get(String(key)) ?? null,
      key: (index) => [...values.keys()][index] ?? null,
      removeItem: (key) => { values.delete(String(key)); },
      setItem: (key, value) => { values.set(String(key), String(value)); },
    };
  };
  Object.defineProperty(window, "localStorage", { configurable: true, value: createStorage() });
  Object.defineProperty(window, "sessionStorage", { configurable: true, value: createStorage() });
}
// jsdom replaces FormData/File/Blob with its own classes, which Node's fetch (used by MSW in tests)
// cannot serialize: a multipart body arrives as "[object FormData]". Use the Node realm's classes so
// avatar uploads reach the MSW handlers as real multipart, as in the browser (plan 006 step 4).
// The Node FormData constructor is taken from a parsed form body (no extra dependency).
if (typeof window !== "undefined") {
  const { File: NodeFile, Blob: NodeBlob } = await import("node:buffer");
  const parsed = await new Request("http://setup.local", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: "a=1",
  }).formData();
  const NodeFormData = parsed.constructor as typeof FormData;
  Object.assign(globalThis, { FormData: NodeFormData, File: NodeFile, Blob: NodeBlob });
}

process.env.NEXT_PUBLIC_API_BASE_URL = "http://localhost:8080/api/v1";
process.env.NEXT_PUBLIC_API_MODE = "mock";

// One MSW handler set for app and tests (research R1).
beforeAll(() => {
  server.listen({ onUnhandledRequest: "error" });
  if (typeof window === "undefined") return;
  // The same realm problem for cancellation: from Node 24, fetch refuses a jsdom AbortSignal, so a request that can be
  // cancelled fails as a network error. Hand it a Node signal that follows the caller's one.
  const intercepted = globalThis.fetch;
  globalThis.fetch = (input, init) => {
    const source = init?.signal;
    if (!source) return intercepted(input, init);
    const node = transferableAbortController();
    if (source.aborted) node.abort(source.reason);
    else source.addEventListener("abort", () => node.abort(source.reason), { once: true });
    return intercepted(input, { ...init, signal: node.signal });
  };
});
afterEach(() => server.resetHandlers());
afterAll(() => server.close());

beforeEach(() => {
  // Node-environment tests (e.g. the /api/backend route handler) have no window or document.
  if (typeof window === "undefined") return;
  resetMockDb();
  window.localStorage.removeItem(TOKEN_STORAGE_KEY);
  window.sessionStorage.clear();
  document.cookie = `${SESSION_HINT_COOKIE}=; Path=/; Max-Age=0`;
  document.cookie = `${LOCALE_COOKIE}=; Path=/; Max-Age=0`;
  resetMockNavigation();
});

afterEach(() => {
  cleanup();
});

// Every render gets the interface texts, in English unless a test sets the cookie (specs/009-i18n).
vi.mock("@testing-library/react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@testing-library/react")>();
  const { withIntl } = await import("./intl");
  return {
    ...actual,
    render: (...[ui, options]: Parameters<typeof actual.render>) => actual.render(ui, withIntl(options)),
    renderHook: (...[callback, options]: Parameters<typeof actual.renderHook>) => actual.renderHook(callback, withIntl(options)),
  };
});

vi.mock("next/navigation", () => ({
  useRouter: () => mockRouter,
  usePathname: () => getMockPathname(),
  useSearchParams: () => getMockSearchParams(),
  redirect: vi.fn(),
}));

vi.mock("next/image", async () => {
  const React = await import("react");

  return {
    default: function MockImage(props: Record<string, unknown>) {
      const rest = { ...props };
      const nonImageProps = [
        "fill",
        "preload",
        "priority",
        "sizes",
        "quality",
        "placeholder",
        "blurDataURL",
        "loader",
        "unoptimized",
      ];

      for (const key of nonImageProps) {
        delete rest[key];
      }

      return React.createElement("img", {
        ...rest,
        src: typeof props.src === "string" ? props.src : "",
        alt: typeof props.alt === "string" ? props.alt : "",
      });
    },
  };
});

vi.mock("next/link", async () => {
  const React = await import("react");

  return {
    useLinkStatus: () => ({ pending: false }),
    default: React.forwardRef<HTMLAnchorElement, Record<string, unknown>>(
      function MockLink(props, ref) {
        const rest = { ...props };
        const href = rest.href;

        for (const key of [
          "href",
          "children",
          "prefetch",
          "replace",
          "scroll",
          "shallow",
          "passHref",
          "legacyBehavior",
          "locale",
        ]) {
          delete rest[key];
        }

        const resolvedHref =
          typeof href === "string"
            ? href
            : href &&
                typeof href === "object" &&
                "pathname" in href &&
                typeof href.pathname === "string"
              ? href.pathname
              : "#";

        return React.createElement(
          "a",
          { ...rest, href: resolvedHref, ref },
          props.children as React.ReactNode,
        );
      },
    ),
  };
});

// Node-environment tests (e.g. route handlers) have no window.
if (typeof window !== "undefined") Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: (query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addListener: () => undefined,
    removeListener: () => undefined,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    dispatchEvent: () => false,
  }),
});

class MockIntersectionObserver implements IntersectionObserver {
  readonly root = null;
  readonly rootMargin = "";
  readonly thresholds = [];

  disconnect = vi.fn();
  observe = vi.fn();
  takeRecords = vi.fn(() => []);
  unobserve = vi.fn();
}

vi.stubGlobal("IntersectionObserver", MockIntersectionObserver);

class MockResizeObserver {
  disconnect = vi.fn();
  observe = vi.fn();
  unobserve = vi.fn();
}

vi.stubGlobal("ResizeObserver", MockResizeObserver);

if (typeof HTMLElement !== "undefined") {
  HTMLElement.prototype.scrollIntoView = vi.fn();
}

if (typeof HTMLDialogElement !== "undefined") {
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function close() {
    if (!this.open) {
      return;
    }

    this.open = false;
    this.dispatchEvent(new Event("close"));
  };
}

if (typeof window !== "undefined") {
  window.scrollTo = vi.fn();
}

// jsdom has no object URLs; the avatar image and preview use them (plan 006 step 6). Tests may override.
if (typeof URL !== "undefined" && typeof URL.createObjectURL !== "function") {
  let next = 0;
  URL.createObjectURL = () => `blob:test-${++next}`;
  URL.revokeObjectURL = () => undefined;
}

// ProseMirror (Tiptap) measures text ranges to scroll the cursor into view; jsdom has no layout, so give it empty geometry (D-049).
if (typeof Range !== "undefined") {
  const empty = () => ({ x: 0, y: 0, width: 0, height: 0, top: 0, right: 0, bottom: 0, left: 0, toJSON: () => ({}) });
  Range.prototype.getBoundingClientRect ??= empty as () => DOMRect;
  Range.prototype.getClientRects ??= (() => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} })) as unknown as () => DOMRectList;
}
if (typeof document !== "undefined") {
  (document as { elementFromPoint?: unknown }).elementFromPoint ??= () => null;
  (document as { elementsFromPoint?: unknown }).elementsFromPoint ??= () => [];
}
if (typeof Element !== "undefined") {
  Element.prototype.getClientRects ??= (() => ({ length: 0, item: () => null, [Symbol.iterator]: function* () {} })) as unknown as () => DOMRectList;
}

configure({ asyncUtilTimeout: 4000 });

