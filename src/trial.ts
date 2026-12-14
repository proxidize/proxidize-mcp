import { get } from "./client.js";
import { logger } from "./logger.js";
import type { CanonicalSubscriptionType } from "./subscriptions.js";

export const USER_INFO_PATHS: Record<CanonicalSubscriptionType, string> = {
  per_proxy_mobile: "/perproxy/mobile/user-info",
  per_gb_mobile: "/pergb/mobile/user-info",
  per_gb_residential: "/pergb/residential/user-info",
};

export async function resolveUserInfoUsername(path: string): Promise<string | null> {
  try {
    const res = await get<{ username?: unknown }>(path);
    return typeof res?.username === "string" && res.username ? res.username : null;
  } catch (err) {
    logger.warn(`failed to read ${path}`, {
      error: err instanceof Error ? err.message : String(err),
    });
    return null;
  }
}

export async function findTrialTypes(
  types: readonly CanonicalSubscriptionType[]
): Promise<CanonicalSubscriptionType[]> {
  const found = await Promise.all(
    types.map(async (type) => ((await resolveUserInfoUsername(USER_INFO_PATHS[type])) ? type : null))
  );
  return found.filter((type): type is CanonicalSubscriptionType => type !== null);
}
