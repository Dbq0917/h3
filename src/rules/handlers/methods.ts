import { HTTPError } from "../../error.ts";
import type { HTTPMethod } from "../../types/h3.ts";
import type { ResolvedMethodsRuleOptions, RuleHandler } from "../types.ts";

/**
 * Reject requests whose method is not in the rule's allowlist.
 *
 * Order `-2` keeps the gate outside `headers` and every response-producing
 * built-in, but inside `cors` (`-3`), so a CORS preflight is still answered
 * before the gate. `restricting` makes the rule fail closed across alternate
 * path readings after a narrower `false` reset.
 */
function createMethodsRule<K extends "methods" | "method">(): RuleHandler<K> {
  return {
    order: -2,
    restricting: true,
    handler: (matched) => {
      const methods = matched.options as ResolvedMethodsRuleOptions;
      const allow = methods.join(", ");
      return function methodsRouteRule(event, next) {
        if (methods.includes(event.req.method.toUpperCase() as HTTPMethod)) {
          return next();
        }
        throw new HTTPError({
          status: 405,
          message: "HTTP method is not allowed",
          headers: { Allow: allow },
        });
      };
    },
  };
}

export const methods: RuleHandler<"methods"> = createMethodsRule<"methods">();
export const method: RuleHandler<"method"> = createMethodsRule<"method">();
