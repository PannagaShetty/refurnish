import { part, plural, useGT } from "gt-react";
import { ChevronDownIcon, ChevronUpIcon, XIcon } from "~/classicIcons";
import { useId, useLayoutEffect, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { Button } from "../ui/button";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import "./ComposerStatusLine.css";

const SUBPIXEL_ROUNDING = 0.5;

function rank(item: ComposerBannerStackItem): number {
  if (item.variant === "error") return 0;
  if (item.variant === "warning") return 1;
  return item.live ? 2 : 3;
}

function isAlert(item: ComposerBannerStackItem): boolean {
  return item.variant === "error" || item.variant === "warning";
}

function plainText(item: ComposerBannerStackItem): string {
  return [item.title, item.description]
    .filter((value): value is string => typeof value === "string" && value.length > 0)
    .join(". ");
}

/**
 * What the app says about this composer, as one muted line under the footer controls, inside the
 * composer shell. The most urgent notice leads; a count opens the rest upward, each with every
 * action it offers. Notices keep their fixed order in the opened list.
 */
export function ComposerStatusLine({
  items,
}: {
  readonly items: ReadonlyArray<ComposerBannerStackItem>;
}) {
  const gt = useGT();
  const listId = useId();
  const [open, setOpen] = useState(false);
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const [text, setText] = useState<HTMLSpanElement | null>(null);
  const [overflowing, setOverflowing] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the line's height to the composer shell, whose tray and card sit above it
  useLayoutEffect(() => {
    if (!root) return;
    const shell = root.closest<HTMLElement>('[data-slot="composer-shell"]');
    if (!shell) return;
    const publish = () =>
      shell.style.setProperty("--composer-status-space", `${root.offsetHeight}px`);
    publish();
    const stopObserving = observeResize([root], publish);
    return () => {
      stopObserving();
      shell.style.removeProperty("--composer-status-space");
    };
  }, [root]);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures whether the leading notice is cut off, so the line offers to open it in full
  useLayoutEffect(() => {
    if (!text) return;
    const measure = () => setOverflowing(text.scrollWidth > text.clientWidth + SUBPIXEL_ROUNDING);
    measure();
    const stopObserving = observeResize([text], measure);
    const mutations = new MutationObserver(measure);
    mutations.observe(text, { childList: true, subtree: true, characterData: true });
    return () => {
      stopObserving();
      mutations.disconnect();
    };
  }, [text]);

  const ordered = [
    ...items.filter((item) => item.group === "environment"),
    ...items.filter((item) => item.group !== "environment"),
  ];
  const top = ordered.reduce<ComposerBannerStackItem | undefined>(
    (best, item) => (best === undefined || rank(item) < rank(best) ? item : best),
    undefined,
  );
  const count = ordered.length;
  const canExpand = count > 1 || Boolean(top?.children) || overflowing;
  const expanded = open && canExpand;
  const hidden = expanded ? [] : ordered.filter((item) => item !== top);

  return (
    <>
      {/* Notices behind the leading one still speak: warnings as alerts, live ones politely. */}
      <div role="alert" className="sr-only">
        {hidden.filter(isAlert).map((item) => (
          <p key={item.id}>{plainText(item)}</p>
        ))}
      </div>
      <div className="sr-only">
        {hidden
          .filter((item) => !isAlert(item) && item.live)
          .map((item) => (
            <p key={item.id}>{item.title}</p>
          ))}
      </div>
      <div role="status" className="sr-only">
        {ordered
          .filter((item) => item.announcement)
          .map((item) => (
            <p key={item.id}>{item.announcement}</p>
          ))}
      </div>
      {top ? (
        <div
          ref={setRoot}
          data-composer-status=""
          data-expanded={expanded || undefined}
          data-chat-composer-collapsed-controls="true"
          onKeyDown={(event) => {
            if (event.key !== "Escape" || !expanded || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            root?.querySelector<HTMLElement>("[data-composer-status-toggle]")?.focus();
          }}
        >
          {expanded ? (
            <div id={listId} data-composer-status-list="">
              {ordered.map((item) => (
                <StatusRow key={item.id} item={item} />
              ))}
            </div>
          ) : null}
          <div
            // One element per leading notice, so a warning that takes the lead is announced.
            key={expanded ? "summary" : top.id}
            data-composer-status-line=""
            role={
              expanded
                ? undefined
                : isAlert(top)
                  ? "alert"
                  : top.toolbarLabel
                    ? "toolbar"
                    : undefined
            }
            aria-label={expanded ? undefined : top.toolbarLabel}
          >
            {expanded ? (
              <>
                <StatusIcon item={top} />
                <span data-composer-status-text="">
                  {gt`${plural(
                    { count },
                    { one: part`${{ count }} notice`, other: part`${{ count }} notices` },
                  )}`}
                </span>
              </>
            ) : (
              <>
                {top.leading ?? <StatusIcon item={top} />}
                <span ref={setText} data-composer-status-text="">
                  {top.title}
                  {top.description ? (
                    <>
                      <span aria-hidden="true" data-composer-status-separator="">
                        {" · "}
                      </span>
                      {top.description}
                    </>
                  ) : null}
                </span>
                <StatusActions item={top} />
              </>
            )}
            {canExpand ? (
              <button
                type="button"
                data-composer-status-toggle=""
                aria-expanded={expanded}
                aria-controls={expanded ? listId : undefined}
                aria-label={
                  expanded
                    ? gt`Hide notices`
                    : count > 1
                      ? gt`Show all ${{ count }} notices`
                      : gt`Show notice details`
                }
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => setOpen(!expanded)}
              >
                {!expanded && count > 1 ? <span>+{count - 1}</span> : null}
                {expanded ? <ChevronDownIcon aria-hidden /> : <ChevronUpIcon aria-hidden />}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}

function StatusIcon({ item }: { readonly item: ComposerBannerStackItem }) {
  return (
    <span aria-hidden data-composer-status-icon="" data-variant={item.variant}>
      {item.icon}
    </span>
  );
}

function StatusActions({ item }: { readonly item: ComposerBannerStackItem }) {
  const gt = useGT();
  if (!item.actions && !item.onDismiss) return null;
  return (
    <span data-composer-status-actions="">
      {item.actions}
      {item.onDismiss ? (
        <Button
          size="icon-xs"
          variant="ghost"
          aria-label={item.dismissLabel ?? gt`Dismiss warning`}
          onClick={item.onDismiss}
        >
          <XIcon />
        </Button>
      ) : null}
    </span>
  );
}

function StatusRow({ item }: { readonly item: ComposerBannerStackItem }) {
  return (
    <div
      data-composer-status-row=""
      role={isAlert(item) ? "alert" : item.toolbarLabel ? "toolbar" : undefined}
      aria-label={item.toolbarLabel}
    >
      <div data-composer-status-head="">
        {item.leading ?? <StatusIcon item={item} />}
        <span data-composer-status-copy="">
          <span data-composer-status-title="">{item.title}</span>
          {item.description ? (
            <>
              {" "}
              <span data-composer-status-description="">{item.description}</span>
            </>
          ) : null}
        </span>
        <StatusActions item={item} />
      </div>
      {item.children ? <div data-composer-status-body="">{item.children}</div> : null}
    </div>
  );
}
