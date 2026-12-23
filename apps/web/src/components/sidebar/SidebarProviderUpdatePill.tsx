import { Spinner } from "~/components/ui/spinner";
import { useNavigate } from "@tanstack/react-router";
import { useAtomValue } from "@effect/atom-react";
import type { ServerProvider } from "@t3tools/contracts";
import { CircleCheckIcon, DownloadIcon, TriangleAlertIcon } from "~/classicIcons";
import { useGT, useMessages } from "gt-react";
import { useEffect, useEffectEvent, useState } from "react";

import { primaryServerProvidersAtom } from "../../state/server";
import { getProviderUpdateSidebarPillView } from "../ProviderUpdateLaunchNotification.logic";
import { type SidebarNotice, SidebarNoticeRow } from "./SidebarNoticeRow";

function latestProviderCheckedAt(
  providers: ReadonlyArray<Pick<ServerProvider, "checkedAt">>,
): string | undefined {
  return providers.reduce<string | undefined>(
    (latest, provider) =>
      latest === undefined || provider.checkedAt > latest ? provider.checkedAt : latest,
    undefined,
  );
}

/**
 * This machine's provider updates: running, finished, failed or still outdated.
 * `coveredByRun`: an "update everything" run is updating them and reports how they end.
 */
export function useProviderUpdateNotice(coveredByRun: boolean): SidebarNotice | null {
  const gt = useGT();
  const messages = useMessages();
  const navigate = useNavigate();
  const providers = useAtomValue(primaryServerProvidersAtom);
  const [dismissedKeys, setDismissedKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [visibleAfterIso, setVisibleAfterIso] = useState<string | undefined>();
  const effectiveVisibleAfterIso = visibleAfterIso ?? latestProviderCheckedAt(providers);
  const view = getProviderUpdateSidebarPillView(
    providers,
    {
      ...(effectiveVisibleAfterIso !== undefined
        ? { visibleAfterIso: effectiveVisibleAfterIso }
        : {}),
      dismissedKeys,
    },
    messages,
  );

  if (visibleAfterIso === undefined && effectiveVisibleAfterIso !== undefined) {
    setVisibleAfterIso(effectiveVisibleAfterIso);
  }

  const dismiss = (keys: ReadonlyArray<string> = []) =>
    setDismissedKeys((previous) => new Set([...previous, ...keys]));
  // The run says how these ended, so they do not show again once it closes.
  if (coveredByRun && view?.dismissKeys) dismiss(view.dismissKeys);

  const viewKey = view?.key;
  const dismissAfterVisibleMs = view?.dismissAfterVisibleMs;
  const dismissShown = useEffectEvent(() => dismiss(view?.dismissKeys));
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- timer that dismisses the notice after it has been visible for dismissAfterVisibleMs
  useEffect(() => {
    if (!dismissAfterVisibleMs || !viewKey) return;
    const timeoutId = window.setTimeout(() => dismissShown(), dismissAfterVisibleMs);
    return () => window.clearTimeout(timeoutId);
  }, [dismissAfterVisibleMs, viewKey]);

  if (!view || coveredByRun) return null;
  const tone = view.tone === "warning" || view.tone === "error" ? view.tone : "default";
  return {
    key: "provider-update",
    tone,
    row: (
      <SidebarNoticeRow
        tone={tone}
        icon={
          view.tone === "loading" ? (
            <Spinner />
          ) : view.tone === "success" ? (
            <CircleCheckIcon />
          ) : view.tone === "error" ? (
            <TriangleAlertIcon />
          ) : (
            <DownloadIcon />
          )
        }
        label={view.title}
        main={
          <button
            type="button"
            aria-label={view.description}
            onClick={() => void navigate({ to: "/settings/providers" })}
          />
        }
        tooltip={view.description}
        {...(view.dismissible
          ? {
              dismiss: {
                label: gt`Dismiss provider update notice`,
                onClick: () => dismiss(view.dismissKeys),
              },
            }
          : {})}
      />
    ),
  };
}
