import { createFileRoute } from "@tanstack/react-router";

import { UsagePage } from "../components/usage/UsagePage";
import { isUsageMetric, type UsageMetric } from "../components/usage/usageShortcuts";

export interface UsageRouteSearch {
  /** Which question the page answers. Without it the page opens on the last one she read. */
  readonly view?: UsageMetric;
}

export const Route = createFileRoute("/_chat/usage")({
  validateSearch: (search: Record<string, unknown>): UsageRouteSearch =>
    isUsageMetric(search.view) ? { view: search.view } : {},
  component: UsagePage,
});
