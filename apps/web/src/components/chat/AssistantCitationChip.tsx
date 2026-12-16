import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { AssistantCitation, ResponseContextRecord } from "@t3tools/contracts";
import {
  assistantCitationLabel,
  serializeAssistantCitation,
  withAssistantCitationComment,
} from "@t3tools/shared/assistantCitations";
import { Link, useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import { QuoteIcon, X } from "~/classicIcons";
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
} from "react";
import {
  findAssistantCitationSourceAnchor,
  type AssistantCitationSourceAnchor,
} from "~/lib/assistantTextSelection";
import {
  assistantCitationRoute,
  openAssistantCitation,
  useSideChatParentId,
} from "../../lib/assistantCitationNavigation";
import { useOwnerWindow } from "../../lib/ownerWindow";
import { cn } from "~/lib/utils";
import { ContextChip, ContextChipLabel } from "../ContextChip";
import {
  AssistantCitationCommentEditor,
  type AssistantCitationSpeechTarget,
} from "./AssistantCitationCommentEditor";
import { observeAssistantCitationCommentSource } from "./AssistantCitationSource";
import "./AssistantCitationQuote.css";
import { textDirection } from "~/textDirection";

function useCitationSourceLinkProps(citation: AssistantCitation) {
  const navigate = useNavigate();
  const parentThreadId = useSideChatParentId(
    scopeThreadRef(citation.environmentId, citation.threadId),
  );
  return {
    ...assistantCitationRoute(citation, parentThreadId),
    "data-markdown-copy": serializeAssistantCitation(citation),
    onClick: (event: ReactMouseEvent<HTMLAnchorElement>) => {
      if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
        return;
      }
      event.preventDefault();
      openAssistantCitation(navigate, citation, parentThreadId);
    },
  };
}

const flat = (text: string) => text.replace(/\s+/g, " ");

export const citationCardClassName =
  "block min-w-0 rounded-lg bg-black/10 px-2.5 py-1.5 text-start text-sm text-muted-foreground! no-underline! wrap-break-word hover:bg-black/14 focus-visible:outline-2 focus-visible:outline-ring dark:bg-black/35 dark:hover:bg-black/50";

export function CitationCardTitle({ children }: { children: ReactNode }) {
  return (
    <span className="block truncate text-xs font-medium text-foreground/80" dir="auto">
      {children}
    </span>
  );
}

/**
 * The card a response shows as inside a message. Clicking it goes to the source; a comment follows
 * as text. `leading` and `trailing` say it starts or ends its block, which already has spacing.
 */
function ResponseCard({
  citation,
  copyMarkdown,
  cardCopyMarkdown = copyMarkdown,
  label,
  title,
  preview,
  comment,
  leading,
  trailing,
}: {
  citation: AssistantCitation;
  copyMarkdown: string;
  cardCopyMarkdown?: string;
  label: string;
  title?: string | undefined;
  preview: ReactNode;
  comment?: string | undefined;
  leading: boolean;
  trailing: boolean;
}) {
  const linkProps = useCitationSourceLinkProps(citation);
  return (
    // One copy boundary for the card and its comment, so a copied card carries the comment once.
    <span
      data-markdown-copy={copyMarkdown}
      className={cn("block", !leading && "mt-[0.65rem]", !trailing && "mb-[0.65rem]")}
    >
      <Link
        {...linkProps}
        // A selection inside the card's boundary copies the card here and the comment as text.
        data-markdown-copy={cardCopyMarkdown}
        // The response is findable in its own message; here it is clamped and mostly hidden.
        data-thread-find-ignore
        aria-label={label}
        // The message's markdown styles colour and underline links; a card is neither.
        className={citationCardClassName}
      >
        {title ? <CitationCardTitle>{title}</CitationCardTitle> : null}
        <span className="line-clamp-2" dir={textDirection(citation.text)}>
          {preview}
        </span>
      </Link>
      {comment ? (
        <span className="mt-1.5 block whitespace-pre-wrap" dir={textDirection(comment)}>
          {comment}
        </span>
      ) : null}
    </span>
  );
}

/** A passage quoted from a response, shown as a quote line with the user's comment under it. */
export function AssistantCitationEmbed({
  citation,
  leading,
  trailing,
}: {
  citation: AssistantCitation;
  leading: boolean;
  trailing: boolean;
}) {
  const gt = useGT();
  const linkProps = useCitationSourceLinkProps(citation);
  const { comment, ...quoted } = citation;
  return (
    // One copy boundary for the quote and its comment, so a copied quote carries the comment once.
    <span
      data-markdown-copy={serializeAssistantCitation(citation)}
      data-citation-quote="embed"
      className={cn("block", !leading && "mt-[0.65rem]", !trailing && "mb-[0.65rem]")}
    >
      <Link
        {...linkProps}
        // A selection inside the quote's boundary copies the quote here and the comment as text.
        data-markdown-copy={serializeAssistantCitation(quoted)}
        // The response is findable in its own message; here it is clamped and mostly hidden.
        data-thread-find-ignore
        data-citation-quote="line"
        aria-label={gt`Go to quoted response: ${{ label: assistantCitationLabel(quoted) }}`}
        // The message's markdown styles colour and underline links; a quote is neither.
        className="text-muted-foreground! no-underline!"
      >
        <span data-citation-quote="text" dir={textDirection(citation.text)}>
          {flat(citation.text)}
        </span>
      </Link>
      {comment ? (
        <span data-citation-quote="sent-comment" dir={textDirection(comment)}>
          {comment}
        </span>
      ) : null}
    </span>
  );
}

/** The response a message replies to: its subagents, when it had any, and how it starts. */
export function ResponseReplyCard({
  record,
  copyMarkdown,
  leading,
  trailing,
}: {
  record: ResponseContextRecord;
  copyMarkdown: string;
  leading: boolean;
  trailing: boolean;
}) {
  const gt = useGT();
  return (
    <ResponseCard
      citation={record.citation}
      copyMarkdown={copyMarkdown}
      label={gt`Go to the response this replies to: ${{ label: record.label }}`}
      title={record.subagents?.map((subagent) => subagent.title).join(", ")}
      preview={flat(record.citation.text)}
      leading={leading}
      trailing={trailing}
    />
  );
}

/** A citation as a chip, where a prompt is shown as one line (queued messages). */
export function AssistantCitationChip({ citation }: { citation: AssistantCitation }) {
  const gt = useGT();
  const sourceLinkProps = useCitationSourceLinkProps(citation);
  const label = assistantCitationLabel(citation);
  return (
    <ContextChip
      kind="citation"
      contentEditable={false}
      data-assistant-citation-chip="true"
      data-markdown-copy={serializeAssistantCitation(citation)}
    >
      <Link
        {...sourceLinkProps}
        className="inline-flex min-w-0 items-center gap-[0.2em] self-baseline text-inherit no-underline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current rounded-sm"
        aria-label={gt`View cited assistant text: ${{ label }}`}
      >
        <QuoteIcon aria-hidden="true" />
        <ContextChipLabel className="max-w-[16em]" dir={textDirection(label)}>
          {label}
        </ContextChipLabel>
      </Link>
    </ContextChip>
  );
}

export type AssistantCitationQuoteComment = {
  /** This quote's comment is the composer's open one. */
  active: boolean;
  /** The text just cited, painted while its comment is open. */
  sourceAnchor?: AssistantCitationSourceAnchor | undefined;
  /** Changes when the comment should take focus, as it does right after Cite. */
  focusRequest?: number | undefined;
  speechTarget?: AssistantCitationSpeechTarget | undefined;
  onActiveChange: (active: boolean, draft: string) => void;
  onSave: (comment: string) => boolean;
  onSubmit: (comment: string) => void;
  onSubmitAndSend?: (comment: string) => boolean;
  onEscape: () => void;
  onDiscard: () => void;
  onDraftChange?: (comment: string) => void;
};

/**
 * A citation in the composer: a quiet quote line that jumps to its source, with its comment
 * written under it as prompt text.
 */
export function AssistantCitationQuote({
  citation,
  comment,
  onRemove,
}: {
  citation: AssistantCitation;
  comment: AssistantCitationQuoteComment;
  onRemove: () => void;
}) {
  const gt = useGT();
  const view = useOwnerWindow();
  const sourceLinkProps = useCitationSourceLinkProps(citation);
  const commentInputRef = useRef<HTMLTextAreaElement>(null);
  const [unavailableSourceAnchor, setUnavailableSourceAnchor] =
    useState<AssistantCitationSourceAnchor | null>(null);
  const { active, sourceAnchor, focusRequest } = comment;
  const citationRef = useRef(citation);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publishes the latest citation to the source observer without restarting it on every saved keystroke
  useEffect(() => {
    citationRef.current = citation;
  });
  const sourceKey = serializeAssistantCitation(withAssistantCitationComment(citation, ""));
  // The timeline virtualizes rows, so a vanished source is routine; the person may still be typing.
  const onSourceUnavailable = useEffectEvent(() => {
    if (sourceAnchor) setUnavailableSourceAnchor(sourceAnchor);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- paints the cited DOM source while this quote's comment is open and reacts when it disappears
  useEffect(() => {
    if (!active || (sourceAnchor && sourceAnchor === unavailableSourceAnchor)) return;
    const anchor =
      sourceAnchor ?? findAssistantCitationSourceAnchor(view.document, citationRef.current);
    if (!anchor) return;
    return observeAssistantCitationCommentSource({
      anchor,
      citation: citationRef.current,
      onUnavailable: onSourceUnavailable,
    });
  }, [active, sourceAnchor, unavailableSourceAnchor, view]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- moves focus into the comment when the composer asks for it, as it does right after Cite
  useEffect(() => {
    const input = commentInputRef.current;
    if (focusRequest === undefined || !input) return;
    input.focus({ preventScroll: true });
    input.setSelectionRange(input.value.length, input.value.length);
    input.scrollIntoView({ block: "nearest" });
  }, [focusRequest]);
  const label = assistantCitationLabel(citation);
  return (
    <span data-citation-quote="item" data-active={active ? "true" : undefined}>
      <span data-citation-quote="line">
        <Link
          {...sourceLinkProps}
          data-citation-quote="source"
          aria-label={gt`View cited assistant text: ${{ label }}`}
          aria-keyshortcuts="Backspace Delete"
        >
          <span data-citation-quote="text" dir={textDirection(citation.text)}>
            {flat(citation.text)}
          </span>
        </Link>
        <button
          type="button"
          data-citation-quote="remove"
          // Backspace or Delete on the focused quote removes it, so Tab goes quote, comment, quote.
          tabIndex={-1}
          aria-label={gt`Remove citation`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onRemove}
        >
          <X aria-hidden="true" />
        </button>
      </span>
      <AssistantCitationCommentEditor
        key={sourceKey}
        citation={citation}
        inputRef={commentInputRef}
        speechTarget={comment.speechTarget}
        active={active}
        onActiveChange={comment.onActiveChange}
        onSave={comment.onSave}
        onSubmit={comment.onSubmit}
        {...(comment.onSubmitAndSend ? { onSubmitAndSend: comment.onSubmitAndSend } : {})}
        onEscape={comment.onEscape}
        onDiscard={comment.onDiscard}
        {...(comment.onDraftChange ? { onDraftChange: comment.onDraftChange } : {})}
      />
    </span>
  );
}
