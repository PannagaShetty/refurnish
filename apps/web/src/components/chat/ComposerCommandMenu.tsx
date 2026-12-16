import { formatProviderSkillDisplayName } from "@t3tools/shared/inlineSkills";
import type { ComposerPathSearchTarget } from "@t3tools/client-runtime/state/threads";
import {
  resolveProviderSkillSourceKind,
  type ProviderSkillSourceKind,
} from "@t3tools/client-runtime/providerSkills";
import {
  type EnvironmentId,
  type EnvironmentMachineKind,
  type ProjectEntry,
  type ProviderDriverKind,
  type ProviderInstanceId,
  type PullRequestContextMetadata,
  type ScopedThreadRef,
  type ServerProviderSkill,
  type ServerProviderSlashCommand,
} from "@t3tools/contracts";
import { MessagesSquareIcon } from "~/classicIcons";
import { msg, useGT, useMessages, type Msg } from "gt-react";
import { memo, useLayoutEffect, useRef, useState } from "react";

import { type ComposerSlashCommand, type ComposerTriggerKind } from "../../composer-logic";
import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Command, CommandGroup, CommandItem, CommandList } from "../ui/command";
import { EnvironmentMachineIcon } from "../EnvironmentMachineIcon";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { ProviderInstanceIcon } from "./ProviderInstanceIcon";
import { resolvePullRequestState } from "../pullRequest/pullRequestPresentation";
import "./ComposerCommandMenu.css";

export type ComposerCommandItem =
  | {
      id: string;
      type: "path";
      path: string;
      pathKind: ProjectEntry["kind"];
      searchTarget: ComposerPathSearchTarget;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "slash-command";
      command: ComposerSlashCommand;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "provider-slash-command";
      provider: ProviderDriverKind;
      command: ServerProviderSlashCommand;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "skill";
      provider: ProviderDriverKind;
      skill: ServerProviderSkill;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "pull-request";
      pullRequest: PullRequestContextMetadata;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "thread";
      thread: ScopedThreadRef;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "environment";
      environmentId: EnvironmentId;
      machine: EnvironmentMachineKind;
      label: string;
      description: string;
    }
  | {
      id: string;
      type: "model";
      instanceId: ProviderInstanceId;
      model: string;
      driverKind: ProviderDriverKind;
      providerDisplayName: string;
      acpRegistryAgentId: string | undefined;
      acpRegistryIconUrl: string | undefined;
      label: string;
      description: string;
    };

export const ComposerCommandMenu = memo(function ComposerCommandMenu(props: {
  listId: string;
  items: ComposerCommandItem[];
  resolvedTheme: "light" | "dark";
  isLoading: boolean;
  triggerKind: ComposerTriggerKind | null;
  emptyStateText?: string;
  activeItemId: string | null;
  onHighlightedItemChange: (itemId: string | null) => void;
  onSelect: (item: ComposerCommandItem) => void;
}) {
  const gt = useGT();
  const m = useMessages();
  const listRef = useRef<HTMLDivElement>(null);
  const pointerHighlightedItemIdRef = useRef<string | null>(null);
  const keyboardHighlightRef = useRef(false);

  const { onHighlightedItemChange } = props;
  const onPointerHighlight = (itemId: string) => {
    pointerHighlightedItemIdRef.current = itemId;
    onHighlightedItemChange(itemId);
  };
  // A keyboard highlight that opens to two lines must stay in view; a hovered row never scrolls.
  const onActiveRowExpand = (row: HTMLElement) => {
    if (keyboardHighlightRef.current) row.scrollIntoView({ block: "nearest" });
  };

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the highlighted menu item's DOM node into view
  useLayoutEffect(() => {
    const pointerHighlightedItemId = pointerHighlightedItemIdRef.current;
    pointerHighlightedItemIdRef.current = null;
    keyboardHighlightRef.current = pointerHighlightedItemId !== props.activeItemId;
    if (!props.activeItemId || !listRef.current) return;
    const el = listRef.current.querySelector<HTMLElement>(
      `[data-composer-item-id="${CSS.escape(props.activeItemId)}"]`,
    );
    if (keyboardHighlightRef.current) {
      el?.scrollIntoView({ block: "nearest" });
    }
  }, [props.activeItemId]);

  return (
    <Command
      autoHighlight={false}
      mode="none"
      onItemHighlighted={(highlightedValue, { reason }) => {
        const itemId = typeof highlightedValue === "string" ? highlightedValue : null;
        if (reason === "pointer" && itemId !== null && itemId !== props.activeItemId) {
          onPointerHighlight(itemId);
          return;
        }
        pointerHighlightedItemIdRef.current = null;
        props.onHighlightedItemChange(itemId);
      }}
    >
      {/* The rows are the top of the composer card; ComposerCommandMenu.css draws the shared surface. */}
      <div
        ref={listRef}
        className="flex min-h-0 w-full flex-col overflow-hidden"
        data-composer-command-drawer="true"
        data-composer-picker=""
      >
        {props.items.length > 0 ? (
          <CommandList
            id={props.listId}
            aria-label={
              props.triggerKind ? m(LISTBOX_LABEL_BY_TRIGGER[props.triggerKind]) : undefined
            }
            className="min-h-0"
            scrollAreaClassName="max-h-72"
          >
            <CommandGroup>
              {props.items.map((item) => (
                <ComposerCommandMenuItem
                  key={item.id}
                  optionId={composerSuggestionOptionId(props.listId, item.id)}
                  item={item}
                  triggerKind={props.triggerKind}
                  resolvedTheme={props.resolvedTheme}
                  isActive={props.activeItemId === item.id}
                  onActiveRowExpand={onActiveRowExpand}
                  onPointerHighlight={onPointerHighlight}
                  onSelect={props.onSelect}
                />
              ))}
            </CommandGroup>
          </CommandList>
        ) : (
          <p data-composer-picker-empty="">
            {props.isLoading
              ? props.triggerKind === "skill" || props.triggerKind === "slash-command"
                ? gt`Searching workspace skills...`
                : props.triggerKind === "pull-request"
                  ? gt`Finding pull request...`
                  : gt`Searching workspace files...`
              : (props.emptyStateText ??
                (props.triggerKind === "skill"
                  ? gt`No skills found. Try / to browse provider commands.`
                  : props.triggerKind === "path"
                    ? gt`No matching files or folders.`
                    : gt`No matching command.`))}
          </p>
        )}
        <span aria-hidden="true" data-composer-picker-seam="" />
      </div>
    </Command>
  );
});

const ComposerCommandMenuItem = memo(function ComposerCommandMenuItem(props: {
  optionId: string;
  item: ComposerCommandItem;
  triggerKind: ComposerTriggerKind | null;
  resolvedTheme: "light" | "dark";
  isActive: boolean;
  onActiveRowExpand: (row: HTMLElement) => void;
  onPointerHighlight: (itemId: string) => void;
  onSelect: (item: ComposerCommandItem) => void;
}) {
  const m = useMessages();
  const skillSourceKind =
    props.item.type === "skill" ? resolveProviderSkillSourceKind(props.item.skill) : null;
  const isSlashSkill =
    props.triggerKind === "slash-command" && props.item.type === "skill" ? props.item.skill : null;
  const pullRequestPresentation =
    props.item.type === "pull-request" ? resolvePullRequestState(props.item.pullRequest, m) : null;
  const rowRef = useRef<HTMLDivElement>(null);
  const descriptionRef = useRef<HTMLSpanElement>(null);
  const [expanded, setExpanded] = useState(false);
  const { onActiveRowExpand } = props;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures the one-line description so only a cut-off one opens the row to two lines
  useLayoutEffect(() => {
    const description = descriptionRef.current;
    if (!props.isActive) {
      setExpanded(false);
      return;
    }
    if (!description) return;
    const measure = () => {
      if (description.scrollWidth > description.clientWidth) setExpanded(true);
    };
    measure();
    return observeResize(description, measure);
  }, [props.isActive]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keeps a row that just grew to two lines inside the scroll viewport
  useLayoutEffect(() => {
    if (expanded && rowRef.current) onActiveRowExpand(rowRef.current);
  }, [expanded, onActiveRowExpand]);

  const label = (
    <span data-composer-picker-label="">
      {isSlashSkill ? (
        <>
          <span data-composer-picker-prefix="">/skill:</span>
          {formatProviderSkillDisplayName(isSlashSkill)}
        </>
      ) : (
        props.item.label
      )}
    </span>
  );
  const source =
    props.isActive && skillSourceKind ? (
      <span data-composer-picker-source="">{m(SKILL_SOURCE_LABEL_BY_KIND[skillSourceKind])}</span>
    ) : null;

  return (
    <CommandItem
      ref={rowRef}
      render={<div id={props.optionId} />}
      aria-selected={props.isActive}
      value={props.item.id}
      data-composer-item-id={props.item.id}
      data-composer-picker-expanded={(props.isActive && expanded) || undefined}
      active={props.isActive}
      onMouseMove={() => {
        if (!props.isActive) props.onPointerHighlight(props.item.id);
      }}
      onMouseDown={(event) => {
        event.preventDefault();
      }}
      onClick={() => {
        props.onSelect(props.item);
      }}
    >
      {props.item.type === "path" ? (
        <PierreEntryIcon
          pathValue={props.item.path}
          kind={props.item.pathKind}
          theme={props.resolvedTheme}
        />
      ) : null}
      {props.item.type === "thread" ? (
        <MessagesSquareIcon aria-hidden="true" className="size-4 shrink-0 text-secondary-label" />
      ) : null}
      {props.item.type === "environment" ? (
        <EnvironmentMachineIcon
          kind={props.item.machine}
          aria-hidden="true"
          className="size-4 shrink-0 text-secondary-label"
        />
      ) : null}
      {props.item.type === "model" ? (
        <ProviderInstanceIcon
          driverKind={props.item.driverKind}
          displayName={props.item.providerDisplayName}
          acpRegistryAgentId={props.item.acpRegistryAgentId}
          acpRegistryIconUrl={props.item.acpRegistryIconUrl}
          className="size-4 shrink-0"
          iconClassName="size-4"
        />
      ) : null}
      {pullRequestPresentation ? (
        <pullRequestPresentation.Icon
          role="img"
          aria-label={pullRequestPresentation.label}
          className={cn("size-4 shrink-0", pullRequestPresentation.toneClassName)}
        />
      ) : null}
      {props.isActive && expanded ? (
        <span data-composer-picker-stack="">
          {label}
          <span data-composer-picker-description="full">{props.item.description}</span>
        </span>
      ) : (
        <>
          {label}
          <span ref={descriptionRef} data-composer-picker-description="">
            {props.item.description}
          </span>
        </>
      )}
      {source}
    </CommandItem>
  );
});

export function composerSuggestionOptionId(listId: string, itemId: string): string {
  // JSON escapes lone UTF-16 surrogates before URI encoding without losing identity.
  return `${listId}-${encodeURIComponent(JSON.stringify(itemId))}`;
}

const LISTBOX_LABEL_BY_TRIGGER: Record<ComposerTriggerKind, string> = {
  path: msg("Files and folders"),
  "pull-request": msg("Pull requests"),
  "slash-command": msg("Commands"),
  skill: msg("Skills"),
};

const SKILL_SOURCE_LABEL_BY_KIND: Record<ProviderSkillSourceKind, string | Msg> = {
  app: msg({ context: "skill source badge" })`App`,
  repo: msg({ context: "skill source badge" })`Repo`,
  project: msg({ context: "skill source badge" })`Project`,
  personal: msg({ context: "skill source badge" })`Personal`,
  system: msg({ context: "skill source badge" })`System`,
  other: msg({ context: "skill source badge" })`Provider`,
};
