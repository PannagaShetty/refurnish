import { discardComposerDraft } from "../../lib/discardComposerDraft";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import type { ContextMenuSource } from "@t3tools/contracts";
import { contextMenuSourceOf } from "../../contextMenuSource";
import { assistantCitationsToPlainText } from "@t3tools/shared/assistantCitations";
import { replaceComposerContextReferences } from "@t3tools/shared/composerContextReferences";
import { composerFileLinksToPlainText } from "@t3tools/shared/composerInlineTokens";
import { T, useGT, useMessages, plural, part } from "gt-react";
import { XIcon } from "~/classicIcons";
import {
  memo,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
} from "react";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { useShallow } from "zustand/react/shallow";
import { terminalContextDisplayLabels } from "~/lib/terminalContext";
import { cn } from "~/lib/utils";
import { markdownProseDirection, textDirection } from "~/textDirection";
import { useTerminalLabelsByThreadKey } from "~/state/terminalSessions";
import { resolveSidebarRowAccessibility } from "../Sidebar.logic";
import {
  composerDraftHasUserContent,
  DraftId,
  useComposerDraftStore,
  type ComposerThreadDraftState,
  type DraftSessionState,
} from "../../composerDraftStore";
import {
  inboxTitleClassName,
  sidebarRowBase,
  sidebarRowActive,
  sidebarRowIdle,
  SidebarInboxMachine,
  SidebarInboxRowContent,
  JUMP_HINT_SLOT_CLASS_NAME,
  JumpHintBadge,
} from "./SidebarThreadRow";
import { ProjectFavicon } from "../ProjectFavicon";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { SIDEBAR_INBOX_ROW_HEIGHT_REM } from "./sidebarRowLayout";

// Drafts always use the inbox row, so a custom card layout must not leave them taller than it.
const DRAFT_ROW_HEIGHT = `${SIDEBAR_INBOX_ROW_HEIGHT_REM}rem`;

const EMPTY_COMPOSER_PARTS = {
  prompt: "",
  images: [],
  persistedAttachments: [],
  files: [],
  terminalContexts: [],
  previewAnnotations: [],
  reviewComments: [],
  threadContexts: [],
  environmentContexts: [],
  replyTo: null,
} as const;

const NO_PROJECTS: ReadonlyArray<EnvironmentProject> = [];
const EMPTY_ENVIRONMENT_IDS: ReadonlyArray<EnvironmentId> = [];
const EMPTY_WANTED_THREAD_KEYS: ReadonlySet<string> = new Set();

/** Terminal labels for draft threads; an unsent draft stays listed while it has a terminal. */
export function useDraftTerminalLabels(): ReadonlyMap<string, string> {
  const draftRefsKey = useComposerDraftStore((store) => {
    const refs: Array<[EnvironmentId, ThreadId]> = [];
    for (const session of Object.values(store.draftThreadsByThreadKey)) {
      if (session.promotedTo == null) refs.push([session.environmentId, session.threadId]);
    }
    if (refs.length === 0) return "";
    refs.sort((left, right) =>
      left[0] === right[0] ? left[1].localeCompare(right[1]) : left[0].localeCompare(right[0]),
    );
    return JSON.stringify(refs);
  });
  const { environmentIds, wantedThreadKeys } = (() => {
    if (draftRefsKey === "") {
      return {
        environmentIds: EMPTY_ENVIRONMENT_IDS,
        wantedThreadKeys: EMPTY_WANTED_THREAD_KEYS,
      };
    }
    const refs = JSON.parse(draftRefsKey) as Array<[EnvironmentId, ThreadId]>;
    const envIds = new Set<EnvironmentId>();
    const threadKeys = new Set<string>();
    for (const [environmentId, threadId] of refs) {
      envIds.add(environmentId);
      threadKeys.add(`${environmentId}:${threadId}`);
    }
    return {
      environmentIds: [...envIds],
      wantedThreadKeys: threadKeys,
    };
  })();
  return useTerminalLabelsByThreadKey(environmentIds, wantedThreadKeys);
}

export function draftTerminalLabel(
  session: DraftSessionState,
  terminalLabels: ReadonlyMap<string, string>,
): string | null {
  return terminalLabels.get(`${session.environmentId}:${session.threadId}`) ?? null;
}

const SidebarDraftRow = memo(function SidebarDraftRow(props: {
  draftId: DraftId;
  composer: ComposerThreadDraftState | null;
  terminalLabel: string | null;
  project: EnvironmentProject | null;
  projectIconFallbacks: ReadonlyArray<EnvironmentProject> | undefined;
  projectDisplayName: string | null;
  /** The draft's machine, unless it is this one. */
  machineLabel: string | null;
  isActive: boolean;
  jumpLabel: string | null;
  onNavigate: (draftId: DraftId) => void;
  onDiscard: (draftId: DraftId) => void;
  onContextMenu: (
    draftId: DraftId,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const { draftId, onContextMenu, onDiscard, onNavigate } = props;
  const composer = props.composer ?? EMPTY_COMPOSER_PARTS;
  const gt = useGT();
  const resolve = useMessages();
  const terminalLabels = terminalContextDisplayLabels(composer.terminalContexts, resolve);
  const promptPreview =
    assistantCitationsToPlainText(
      composerFileLinksToPlainText(
        replaceComposerContextReferences(
          composer.prompt,
          (occurrence) =>
            (occurrence.kind === "terminal"
              ? terminalLabels.get(occurrence.contextId)
              : undefined) ?? occurrence.label,
        ),
      ),
    )
      .trim()
      .split("\n", 1)[0] ?? "";
  // images mirrors persistedAttachments once rehydration finishes; before
  // that only the persisted list is populated, hence max not sum.
  const attachmentCount =
    Math.max(composer.images.length, composer.persistedAttachments.length) +
    composer.files.length +
    composer.terminalContexts.length +
    composer.previewAnnotations.length +
    composer.reviewComments.length +
    composer.threadContexts.length +
    composer.environmentContexts.length +
    (composer.replyTo ? 1 : 0);
  const preview =
    promptPreview.length > 0
      ? promptPreview
      : attachmentCount === 0
        ? (props.terminalLabel ?? gt`New thread`)
        : gt`${plural(
            { count: attachmentCount },
            {
              one: part`${{ count: attachmentCount }} attachment`,
              other: part`${{ count: attachmentCount }} attachments`,
            },
          )}`;
  const accessibility = resolveSidebarRowAccessibility({
    title: preview,
    statusLabel: gt`Unsent draft`,
    projectDisplayName: props.projectDisplayName,
    isActive: props.isActive,
  });
  const handleActivate = () => onNavigate(draftId);
  const handleKeyDown = (event: ReactKeyboardEvent) => {
    // Keys targeting the nested discard button belong to the button:
    // preventDefault here would swallow Space's synthesized click and
    // navigate instead of discarding.
    if ((event.target as HTMLElement).closest("button")) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      onContextMenu(draftId, { x: rect.left, y: rect.bottom }, "keyboard");
    } else if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onNavigate(draftId);
    }
  };
  const handleContextMenu = (event: ReactMouseEvent) => {
    event.preventDefault();
    onContextMenu(draftId, { x: event.clientX, y: event.clientY }, contextMenuSourceOf(event));
  };
  const handleDiscard = (event: ReactMouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    onDiscard(draftId);
  };
  return (
    <li className="list-none">
      <div
        role="button"
        tabIndex={0}
        data-sidebar-row={`draft:${draftId}`}
        data-sidebar-parent="shelf:drafts"
        aria-label={accessibility.label}
        aria-description={props.machineLabel ?? undefined}
        aria-current={accessibility.current}
        data-testid="sidebar-draft-row"
        data-row-style="inbox"
        className={cn(sidebarRowBase, props.isActive ? sidebarRowActive : sidebarRowIdle)}
        onClick={handleActivate}
        onContextMenu={handleContextMenu}
        onKeyDown={handleKeyDown}
      >
        <SidebarInboxRowContent
          height={DRAFT_ROW_HEIGHT}
          title={
            <span
              className={inboxTitleClassName(props.isActive)}
              dir={markdownProseDirection(preview)}
            >
              {preview}
            </span>
          }
          status={
            <span
              className={cn(
                "grid shrink-0 items-center justify-items-end text-inbox-detail text-secondary-label",
                props.jumpLabel && JUMP_HINT_SLOT_CLASS_NAME,
              )}
            >
              <span className="col-start-1 row-start-1 text-warning-foreground group-any-hover/sidebar-row:invisible group-has-[:focus-visible]/sidebar-row:invisible">
                <T>Draft</T>
              </span>
              <SharedTooltipTrigger
                render={
                  <button
                    type="button"
                    aria-label={gt`Discard draft`}
                    onClick={handleDiscard}
                    className="pointer-events-none col-start-1 row-start-1 inline-flex cursor-pointer items-center rounded-md bg-transparent px-1 text-muted-foreground opacity-0 transition-opacity hover:text-foreground focus-visible:pointer-events-auto focus-visible:opacity-100 group-any-hover/sidebar-row:pointer-events-auto group-any-hover/sidebar-row:opacity-100"
                  >
                    <XIcon className="size-3.5" />
                  </button>
                }
                label={
                  <>
                    <T>Discard draft</T>
                  </>
                }
              />
              {props.jumpLabel ? <JumpHintBadge label={props.jumpLabel} /> : null}
            </span>
          }
          detail={
            props.projectDisplayName || props.machineLabel !== null ? (
              <>
                {props.project && !props.project.isScratch ? (
                  <ProjectFavicon
                    project={props.project}
                    fallbackProjects={props.projectIconFallbacks ?? NO_PROJECTS}
                    className="size-3.5 shrink-0"
                  />
                ) : null}
                {props.projectDisplayName ? (
                  <span className="min-w-0 truncate" dir={textDirection(props.projectDisplayName)}>
                    {props.projectDisplayName}
                  </span>
                ) : null}
                {props.machineLabel !== null ? (
                  <span data-inbox-row-end className="ms-auto max-w-2/5 shrink-0">
                    <SidebarInboxMachine label={props.machineLabel} />
                  </span>
                ) : null}
              </>
            ) : null
          }
        />
      </div>
    </li>
  );
});

function listedDraftComposer(draftId: string | null): ComposerThreadDraftState | null {
  if (draftId === null) return null;
  const store = useComposerDraftStore.getState();
  const session = store.draftThreadsByThreadKey[draftId];
  const composer = store.draftsByThreadKey[draftId];
  return session && session.promotedTo == null && composer && composerDraftHasUserContent(composer)
    ? composer
    : null;
}

/**
 * Unsent drafts for the Drafts section, newest first. The open draft keeps the
 * row it had on arrival (frozen content), so its row and jump number stay put.
 */
export function useSidebarDrafts(
  scopedProjectKeys: ReadonlySet<string> | null,
  routeDraftId: string | null,
  terminalLabels: ReadonlyMap<string, string>,
): { draftIds: readonly DraftId[]; routeDraftComposer: ComposerThreadDraftState | null } {
  const [frozenRoute, setFrozenRoute] = useState<{
    routeDraftId: string | null;
    composer: ComposerThreadDraftState | null;
  }>({ routeDraftId: null, composer: null });
  if (frozenRoute.routeDraftId !== routeDraftId) {
    setFrozenRoute({ routeDraftId, composer: listedDraftComposer(routeDraftId) });
  }
  const routeDraftComposer =
    frozenRoute.routeDraftId === routeDraftId ? frozenRoute.composer : null;
  const draftIds = useComposerDraftStore(
    useShallow((store) => {
      const listed: [string, DraftSessionState][] = [];
      for (const [draftKey, session] of Object.entries(store.draftThreadsByThreadKey)) {
        if (session.promotedTo != null) continue;
        if (
          scopedProjectKeys !== null &&
          !scopedProjectKeys.has(`${session.environmentId}:${session.projectId}`)
        ) {
          continue;
        }
        // Composer edits stay frozen while open; terminals come and go live.
        const isListed =
          draftTerminalLabel(session, terminalLabels) !== null ||
          (draftKey === routeDraftId
            ? routeDraftComposer !== null
            : composerDraftHasUserContent(store.draftsByThreadKey[draftKey]));
        if (isListed) listed.push([draftKey, session]);
      }
      listed.sort(([, left], [, right]) => right.createdAt.localeCompare(left.createdAt));
      return listed.map(([draftKey]) => DraftId.make(draftKey));
    }),
  );
  return { draftIds, routeDraftComposer };
}

export const SidebarDraftBlock = memo(function SidebarDraftBlock(props: {
  draftIds: readonly DraftId[];
  routeDraftComposer: ComposerThreadDraftState | null;
  terminalLabels: ReadonlyMap<string, string>;
  jumpLabelByDraftId: ReadonlyMap<DraftId, string> | null;
  projectByKey: ReadonlyMap<string, EnvironmentProject>;
  projectIconFallbacksByKey: ReadonlyMap<string, ReadonlyArray<EnvironmentProject>>;
  projectDisplayNameByKey: ReadonlyMap<string, string>;
  /** Every machine but this one. */
  remoteMachineLabelById: ReadonlyMap<EnvironmentId, string>;
  routeDraftId: string | null;
  onNavigateToDraft: (draftId: DraftId) => void;
  onDraftContextMenu: (
    draftId: DraftId,
    position: { x: number; y: number },
    source: ContextMenuSource,
  ) => void;
}) {
  const draftThreadsByThreadKey = useComposerDraftStore((store) => store.draftThreadsByThreadKey);
  const draftsByThreadKey = useComposerDraftStore(
    useShallow((store) =>
      Object.fromEntries(
        // The open draft shows its frozen composer, so its keystrokes need no render here.
        props.draftIds.flatMap((draftId) =>
          draftId === props.routeDraftId && props.routeDraftComposer !== null
            ? []
            : [[draftId, store.draftsByThreadKey[draftId]] as const],
        ),
      ),
    ),
  );
  const drafts = props.draftIds.flatMap((draftId) => {
    const session = draftThreadsByThreadKey[draftId];
    const composer =
      (draftId === props.routeDraftId ? props.routeDraftComposer : null) ??
      draftsByThreadKey[draftId] ??
      null;
    return session ? [{ draftId, session, composer }] : [];
  });
  if (drafts.length === 0) {
    return null;
  }
  return (
    <>
      {drafts.map(({ composer, draftId, session }) => {
        const projectKey = `${session.environmentId}:${session.projectId}`;
        return (
          <SidebarDraftRow
            key={draftId}
            draftId={draftId}
            composer={composer}
            terminalLabel={draftTerminalLabel(session, props.terminalLabels)}
            project={props.projectByKey.get(projectKey) ?? null}
            projectIconFallbacks={props.projectIconFallbacksByKey.get(projectKey)}
            projectDisplayName={props.projectDisplayNameByKey.get(projectKey) ?? null}
            machineLabel={props.remoteMachineLabelById.get(session.environmentId) ?? null}
            isActive={draftId === props.routeDraftId}
            jumpLabel={props.jumpLabelByDraftId?.get(draftId) ?? null}
            onNavigate={props.onNavigateToDraft}
            onDiscard={discardComposerDraft}
            onContextMenu={props.onDraftContextMenu}
          />
        );
      })}
    </>
  );
});
