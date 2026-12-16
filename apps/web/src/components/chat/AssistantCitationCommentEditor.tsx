import { ASSISTANT_CITATION_MAX_COMMENT_LENGTH, type AssistantCitation } from "@t3tools/contracts";
import { T, useGT, Var } from "gt-react";
import { use, useEffect, useEffectEvent, useRef, useState, type RefObject } from "react";
import { flushSync } from "react-dom";

import { useFormattingLocale } from "~/i18n/I18nProvider";
import type { VoiceInputPersistentDraft } from "~/speech/useEnvironmentSpeechInput";
import {
  TextFieldDictationCover,
  TextFieldSpeechControls,
  useTextFieldSpeech,
} from "~/speech/useTextFieldSpeech";
import { textDirection } from "~/textDirection";

import { ComposerContextActionsContext } from "../composerContextActions";
import { assistantCitationCommentChanged } from "./assistantCitationCommentDismissal";
import { ComposerDictationLevel } from "./ComposerSpeechButton";

export type AssistantCitationSpeechTarget = {
  readonly ownerKey: string;
  readonly label?: string | null | undefined;
  readonly persistentDraft?: VoiceInputPersistentDraft | undefined;
};

/**
 * The comment under a quote in the composer. It reads like prompt text and saves as it is typed;
 * Enter returns to the prompt, Command/Ctrl+Enter sends, and Escape asks before it drops text that
 * could not be saved.
 */
export function AssistantCitationCommentEditor({
  citation,
  inputRef,
  speechTarget,
  active,
  onActiveChange,
  onSave,
  onSubmit,
  onSubmitAndSend,
  onEscape,
  onDiscard,
  onDraftChange,
}: {
  citation: AssistantCitation;
  inputRef?: RefObject<HTMLTextAreaElement | null>;
  speechTarget?: AssistantCitationSpeechTarget | undefined;
  /** This field holds the composer's open comment. */
  active: boolean;
  onActiveChange: (active: boolean, draft: string) => void;
  /** Saves the comment into the prompt; false when it could not be saved. */
  onSave: (comment: string) => boolean;
  onSubmit: (comment: string) => void;
  onSubmitAndSend?: (comment: string) => boolean;
  /** Escape with nothing unsaved. */
  onEscape: () => void;
  /** The person chose to drop text that could not be saved. */
  onDiscard: () => void;
  onDraftChange?: (comment: string) => void;
}) {
  const gt = useGT();
  const locale = useFormattingLocale();
  const [comment, setComment] = useState(citation.comment ?? "");
  const [syncedComment, setSyncedComment] = useState(citation.comment);
  // Undo, redo or a rewrite of the prompt changed the saved comment under the field.
  if (syncedComment !== citation.comment) {
    setSyncedComment(citation.comment);
    if (assistantCitationCommentChanged(comment, citation.comment)) {
      setComment(citation.comment ?? "");
    }
  }
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const keepEditingRef = useRef<HTMLButtonElement>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const localInputRef = useRef<HTMLTextAreaElement | null>(null);
  const textareaRef = inputRef ?? localInputRef;
  const mountedRef = useRef(true);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- tracks mount state so a queued dictation callback does not dispatch into a field that already unmounted during a thread switch
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const { environmentId, projectId } = use(ComposerContextActionsContext);
  const updateComment = (text: string) => {
    setComment(text);
    onDraftChange?.(text);
    if (text.length <= ASSISTANT_CITATION_MAX_COMMENT_LENGTH) onSave(text);
  };
  const speech = useTextFieldSpeech({
    environmentId: environmentId ?? citation.environmentId,
    projectId,
    ownerKey:
      speechTarget?.ownerKey ??
      JSON.stringify([
        "citation",
        environmentId,
        citation.threadId,
        citation.messageId,
        citation.start,
        citation.end,
      ]),
    label: speechTarget?.label,
    persistentDraft: speechTarget?.persistentDraft,
    text: comment,
    textareaRef,
    onTextChange: updateComment,
  });
  // Dictation and its setup dialog keep the field active, so the recording keeps its owner.
  const busy = speech.state.phase !== "idle" || speech.setup.open;
  const focusInside = () => {
    const root = rootRef.current;
    return root !== null && root.contains(root.ownerDocument.activeElement);
  };
  const releaseAfterDictation = useEffectEvent(() => {
    if (active && !focusInside()) onActiveChange(false, comment);
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- releases the open comment once dictation that outlived the field's focus has finished
  useEffect(() => {
    if (!busy) releaseAfterDictation();
  }, [busy]);
  const confirmDiscard = () => {
    if (!assistantCitationCommentChanged(comment, citation.comment)) return false;
    flushSync(() => setConfirmingDiscard(true));
    keepEditingRef.current?.focus();
    return true;
  };
  const discard = () => {
    speech.cancel();
    setConfirmingDiscard(false);
    setComment(citation.comment ?? "");
    onDiscard();
  };
  // The textarea keeps its caret and selection while blurred, so focusing it resumes exactly there.
  const keepEditing = () => {
    flushSync(() => setConfirmingDiscard(false));
    textareaRef.current?.focus();
  };
  const commentTooLong = comment.length > ASSISTANT_CITATION_MAX_COMMENT_LENGTH;
  const submit = (send: boolean) => {
    if (speech.preparing) return;
    speech.submitAfterDictation((text) => {
      if (!mountedRef.current || text.length > ASSISTANT_CITATION_MAX_COMMENT_LENGTH) return;
      if (send && onSubmitAndSend) onSubmitAndSend(text);
      else onSubmit(text);
    });
  };
  const showControls = active || busy;

  return (
    <span
      ref={rootRef}
      data-citation-comment-editor="true"
      data-citation-quote="comment"
      data-empty={comment.length === 0 && !busy ? "true" : undefined}
      data-active={showControls ? "true" : undefined}
      onFocus={() => {
        if (!active) onActiveChange(true, comment);
      }}
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (next instanceof Node && event.currentTarget.contains(next)) return;
        if (!busy) onActiveChange(false, comment);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing || event.keyCode === 229) return;
        if (event.key === "Escape") {
          event.preventDefault();
          if (confirmingDiscard) keepEditing();
          else if (speech.state.phase !== "idle") speech.cancel();
          else if (!confirmDiscard()) onEscape();
        }
      }}
    >
      <span data-citation-quote="comment-row">
        <TextFieldDictationCover speech={speech} inset="flush">
          <textarea
            ref={textareaRef}
            readOnly={speech.freezesEditor}
            aria-label={gt`Comment on selected text`}
            aria-description={gt`Enter to save the citation comment; Command/Ctrl+Enter to save and send; Shift+Enter for a new line.`}
            aria-invalid={commentTooLong || undefined}
            placeholder={gt`Add an optional comment...`}
            rows={1}
            spellCheck
            dir={textDirection(comment)}
            data-citation-quote="comment-field"
            value={comment}
            // Only user input ends the question; dictation focuses the field programmatically when it lands.
            onChange={(event) => {
              setConfirmingDiscard(false);
              updateComment(event.currentTarget.value);
            }}
            onPointerDown={() => flushSync(() => setConfirmingDiscard(false))}
            // Late dictation refocuses the field; keep the question in control so Enter cannot drop it.
            onFocus={() => {
              if (confirmingDiscard) keepEditingRef.current?.focus();
            }}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.altKey &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229
              ) {
                event.preventDefault();
                submit(event.metaKey || event.ctrlKey);
              }
            }}
          />
        </TextFieldDictationCover>
        {showControls ? (
          <span data-citation-quote="comment-controls">
            {speech.draftHadText &&
            (speech.state.phase === "recording" || speech.state.phase === "transcribing") ? (
              <ComposerDictationLevel
                ownerKey={speech.ownerKey}
                live={speech.state.phase === "recording"}
                size="compact"
              />
            ) : null}
            <TextFieldSpeechControls speech={speech} />
          </span>
        ) : null}
      </span>
      {commentTooLong ? (
        <span role="status" data-citation-quote="comment-error">
          <T>
            Comments can contain up to{" "}
            <Var>{ASSISTANT_CITATION_MAX_COMMENT_LENGTH.toLocaleString(locale)}</Var> characters.
          </T>
        </span>
      ) : null}
      {confirmingDiscard ? (
        <span data-citation-quote="comment-confirm">
          <span role="status">
            <T>Discard your comment?</T>
          </span>
          <button type="button" data-citation-quote="comment-action" onClick={discard}>
            <T>Discard</T>
          </button>
          <button
            ref={keepEditingRef}
            type="button"
            data-citation-quote="comment-action"
            onClick={keepEditing}
          >
            <T>Keep editing</T>
          </button>
        </span>
      ) : null}
    </span>
  );
}
