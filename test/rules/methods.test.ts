import { H3 } from "../../src/index.ts";
import { describe, expect, it } from "vitest";
import { compileFindRouteRules } from "../../src/rules/compiler.ts";
import type { CompileRouteRulesOptions } from "../../src/rules/compiler.ts";
import { methods } from "../../src/rules/handlers/methods.ts";
import { createMatcherFromFind, createRouteRulesMatcher } from "../../src/rules/match.ts";
import { routeRules } from "../../src/rules/middleware.ts";
import { normalizeRouteRules } from "../../src/rules/normalize.ts";
import type { FindRouteRules, RouteRulesMatcher } from "../../src/rules/match.ts";
import type { RouteRuleConfig } from "../../src/rules/types.ts";

const createApp = (config: Record<string, RouteRuleConfig>) => {
  const app = new H3();
  app.use(routeRules(config));
  return app;
};

function evaluateCompiled(
  config: Record<string, RouteRuleConfig>,
  opts?: CompileRouteRulesOptions,
): RouteRulesMatcher {
  const code = compileFindRouteRules(config, opts);
  // eslint-disable-next-line no-new-func
  const find = new Function("__ruleHandlers__$methods", `return (${code});`)(
    methods,
  ) as FindRouteRules;
  return createMatcherFromFind(find);
}

describe("methods rule", () => {
  it("blocks a disallowed method before the handler and reports the real allowlist", async () => {
    let reached = false;
    const app = createApp({ "/methods/**": { methods: ["GET"] } });
    app.all("/methods/x", () => {
      reached = true;
      return "ok";
    });

    const res = await app.fetch(new Request("http://test/methods/x", { method: "DELETE" }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
    expect(reached).toBe(false);
  });

  it("allows GET and its implicit HEAD, but not an unrelated method", async () => {
    const app = createApp({ "/methods/**": { methods: ["GET"] } });
    app.all("/methods/x", (event) => event.req.method);

    expect((await app.fetch(new Request("http://test/methods/x"))).status).toBe(200);
    expect((await app.fetch(new Request("http://test/methods/x", { method: "HEAD" }))).status).toBe(
      200,
    );
    expect((await app.fetch(new Request("http://test/methods/x", { method: "POST" }))).status).toBe(
      405,
    );
  });

  it("normalizes lowercase input and de-duplicates methods", async () => {
    const rules = normalizeRouteRules({
      "/x/**": { methods: ["get", "GET", "post"] },
    });
    expect(rules["/x/**"]!.methods).toEqual(["GET", "POST", "HEAD"]);
  });

  it("supports the object form", async () => {
    const app = createApp({ "/methods/**": { methods: { allow: ["POST"] } } });
    app.all("/methods/x", () => "ok");
    expect((await app.fetch(new Request("http://test/methods/x", { method: "POST" }))).status).toBe(
      200,
    );
    const res = await app.fetch(new Request("http://test/methods/x"));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("POST");
  });

  it("a narrower `false` reset disables the inherited gate", async () => {
    let reached = false;
    const app = createApp({
      "/methods/**": { methods: ["GET"] },
      "/methods/open/**": { methods: false },
    });
    app.all("/methods/open/x", () => {
      reached = true;
      return "ok";
    });
    const res = await app.fetch(new Request("http://test/methods/open/x", { method: "DELETE" }));
    expect(res.status).toBe(200);
    expect(reached).toBe(true);
  });

  it("does not fail open across an alternate path reading after a reset", async () => {
    // The served path is inside the reset, so its gate is removed. Its canonical
    // reading is back under the broad pattern; the restricting gate must be
    // re-added there rather than leaving the broad rule's exemption open.
    let reached = false;
    const app = createApp({
      "/gate/**": { methods: ["GET"] },
      "/gate/off/**": { methods: false },
    });
    app.all("/gate/**", () => {
      reached = true;
      return "ok";
    });
    const res = await app.fetch(
      new Request("http://test/gate/off/..%2fgate/secret", { method: "POST" }),
    );
    expect(res.status).toBe(405);
    expect(reached).toBe(false);
  });

  it("answers CORS preflight before the gate", async () => {
    const app = createApp({
      "/methods/**": { methods: ["GET"], cors: true },
    });
    app.all("/methods/x", () => "ok");
    const res = await app.fetch(
      new Request("http://test/methods/x", {
        method: "OPTIONS",
        headers: {
          origin: "https://example.com",
          "access-control-request-method": "POST",
        },
      }),
    );
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("*");
  });

  it("survives compilation into the rule table", () => {
    const config = { "/methods/**": { methods: ["GET"] } };
    const runtime = createRouteRulesMatcher(normalizeRouteRules(config));
    const compiled = evaluateCompiled(config);
    for (const method of ["GET", "HEAD", "POST"]) {
      expect(compiled(method, "/methods/x").routeRules.methods, method).toEqual(
        runtime(method, "/methods/x").routeRules.methods,
      );
      expect(compiled(method, "/methods/x").routeRuleMiddleware, method).toHaveLength(1);
    }
  });

  it("survives pre-merged compilation, including a reset", () => {
    const config: Record<string, RouteRuleConfig> = {
      "/methods/**": { methods: ["GET"] },
      "/methods/open/**": { methods: false },
    };
    const runtime = createRouteRulesMatcher(normalizeRouteRules(config), { preMerge: true });
    const compiled = evaluateCompiled(config, { preMerge: true });
    for (const [method, path] of [
      ["GET", "/methods/x"],
      ["POST", "/methods/open/x"],
    ] as const) {
      expect(compiled(method, path).routeRules.methods, `${method} ${path}`).toEqual(
        runtime(method, path).routeRules.methods,
      );
    }
  });

  it("supports the `method` alias with the same gate semantics", async () => {
    const app = createApp({ "/methods/**": { method: ["GET"] } });
    app.all("/methods/x", () => "ok");
    const res = await app.fetch(new Request("http://test/methods/x", { method: "DELETE" }));
    expect(res.status).toBe(405);
    expect(res.headers.get("allow")).toBe("GET, HEAD");
  });
});
