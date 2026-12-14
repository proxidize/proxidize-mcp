import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import axios from "axios";
import { get } from "../client.js";
import { getMode } from "../context.js";
import { ok } from "../result.js";
import { findTrialTypes } from "../trial.js";
import { outputSchemas } from "../schemas.js";
import type { Paginated, Subscription } from "../schemas.js";
import {
  canonicalSubscriptionTypes,
  CanonicalSubscriptionTypeSchema,
  type CanonicalSubscriptionType,
  filterSubscriptionResponse,
  toLegacyWireType,
} from "../subscriptions.js";

async function getAllSubscriptions(): Promise<Paginated<Subscription>> {
  const wireTypes = [...new Set(canonicalSubscriptionTypes.map(toLegacyWireType))];
  const responses = await Promise.all(
    wireTypes.map((type) =>
      get<Paginated<Subscription>>("/subscription", { type })
    )
  );

  const seen = new Set<string>();
  const data = responses
    .flatMap((response) => response.data)
    .filter(
      (subscription) =>
        (canonicalSubscriptionTypes as readonly string[]).includes(
          subscription.subscription_type_name
        ) &&
        !seen.has(subscription.id) &&
        Boolean(seen.add(subscription.id))
    );

  return { perPage: data.length, page: 1, total: data.length, data };
}

const GET_A_PLAN = "If you don't have a plan yet, you can get one at https://proxidize.com.";

export function noPlanNote(): string {
  return getMode() === "http"
    ? "No active Proxidize plan was found for the account you're signed in with, so no proxy tools are available. " +
        "If you expected plans, you may have signed in with a different Proxidize account: disconnect Proxidize in your AI app and reconnect with the right one. " +
        `${GET_A_PLAN} Reconnect after buying so the tools appear.`
    : "No active Proxidize plan was found for this PROXIDIZE_API_TOKEN, so no proxy tools are available. " +
        'If you expected plans, the token may belong to a different account: copy the right one from https://www.app.proxidize.com/settings/ ("API Token"), update your MCP config and restart your MCP client. ' +
        `${GET_A_PLAN} Restart your MCP client after buying so the tools appear.`;
}

const TRIAL_NOTE_PREFIX =
  "This account has no paid subscription but is on an active free trial, so the proxy tools are available. " +
  "get_subscription only lists paid plans, so this empty list does not mean the account has no access. " +
  "Do not tell the user they have no plan. ";

async function subscriptionsResult(
  data: Paginated<Subscription>,
  scope: "all" | CanonicalSubscriptionType
): Promise<CallToolResult> {
  const result = ok(data);
  if (data.data.length > 0) return result;

  const trialTypes = await findTrialTypes(scope === "all" ? canonicalSubscriptionTypes : [scope]);
  let text: string;
  if (trialTypes.length > 0) {
    text = `${TRIAL_NOTE_PREFIX}Trial plans: ${trialTypes.join(", ")}.`;
  } else if (scope === "all") {
    text = noPlanNote();
  } else {
    text = `No active ${scope} plan was found for this account. Call get_subscription without a type to see every plan on the account.`;
  }
  result.content.push({ type: "text", text });
  return result;
}

export function registerAccountTools(
  server: McpServer,
  options: { outboundIp?: boolean } = {}
) {
  server.registerTool(
    "get_subscription",
    {
      title: "Get Subscription",
      description:
        "Get active Proxidize subscriptions. Returns plan type, status, dates, and your proxy username. " +
        "Omit type to list every active plan.",
      inputSchema: {
        type: CanonicalSubscriptionTypeSchema.optional().describe(
          "Canonical subscription type to query. Omit for all plans."
        ),
      },
      outputSchema: outputSchemas.paginatedSubscriptions,
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ type }) => {
      if (!type) {
        return await subscriptionsResult(await getAllSubscriptions(), "all");
      }

      const data = filterSubscriptionResponse(
        await get<Paginated<Subscription>>("/subscription", {
          type: toLegacyWireType(type),
        }),
        type
      );
      return await subscriptionsResult(data, type);
    }
  );

  // get_outbound_ip reports the IP of the machine running this server. Locally
  // that is the user's own machine (what they want to whitelist). On the hosted
  // server it would be OUR server's IP, a wrong answer that could get our box
  // whitelisted on a customer's proxies, so the hosted server leaves it out.
  if (options.outboundIp === false) return;

  server.registerTool(
    "get_outbound_ip",
    {
      title: "Get Outbound IP",
      description:
        "Get the public outbound IP address of the machine running this MCP server. Useful for source-IP whitelisting.",
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async () => {
      const { data } = await axios.get("https://api.ipify.org", {
        timeout: 5000,
      });
      return ok({ ip: data });
    }
  );
}
