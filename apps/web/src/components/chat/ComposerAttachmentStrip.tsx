import type {
  ChatAttachment,
  ChatFileAttachment,
  EnvironmentId,
  ScopedThreadRef,
  SnapShotSource,
} from "@t3tools/contracts";
import { formatAttachmentSize } from "@t3tools/client-runtime/state/attachments";
import { voiceMessageDuration } from "@t3tools/shared/speech";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { T, useGT, useMessages, plural, part } from "gt-react";
import {
  ChevronUpIcon,
  CircleAlertIcon,
  FileIcon,
  FolderIcon,
  ImageIcon,
  PlusIcon,
  PlayIcon,
  XIcon,
} from "~/classicIcons";
import {
  type ComponentProps,
  type CSSProperties,
  type ReactNode,
  type Ref,
  useLayoutEffect,
  useRef,
  useState,
} from "react";

import {
  type ComposerFileAttachment,
  type ComposerImageAttachment,
  type DraftId,
  composerFileNeedsReattach,
} from "../../composerDraftStore";
import { retryAttachmentUpload, useAttachmentUploadStore } from "../../lib/attachmentUploadQueue";
import { textDirection } from "../../textDirection";
import {
  attachmentUploadFailureText,
  type AttachmentUploadState,
} from "../../lib/attachmentUploadState";
import { useAttachmentUploadProgress } from "../../hooks/useAttachmentUploadProgress";
import { isHeicImageFile } from "../../lib/imageCompression";
import {
  type PendingSnapShotAnimation,
  scheduleSnapShotAnimationDestination,
  setSnapShotAnimationDestination,
  shouldAnimateSnapShotArrival,
} from "../../lib/snapShotAnimation";
import { cn } from "~/lib/utils";
import { observeResize } from "~/lib/observeResize";
import { getRestingComposerImagePreviewCounts } from "../composerFooterLayout";
import { RefreshIcon } from "~/components/ui/refresh-icon";
import { AttachmentFilePreview } from "../files/AttachmentFilePreview";
import { InlineAudioPreview } from "../files/InlineAudioPreview";
import { AttachmentImage } from "../media/AttachmentImage";
import { Button } from "../ui/button";
import { Dialog, DialogPopup, DialogTitle } from "../ui/dialog";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { ComposerImageThumbnail } from "./ComposerImageThumbnail";
import { isQueuedFileAttachment } from "./queuedMessageEdit";
import { fileFitsUploadLimit } from "./composerAttachmentFiles";
import { composerFloatingLayerProps } from "./composerEventScope";
import { readComposerSurfaceStyle } from "./ComposerCommandMenuLayer";
import "./ComposerCommandMenu.css";
import type { PreparingComposerImage } from "./preparingComposerImages";
import {
  attachVideoThumbnail,
  buildExpandedImagePreview,
  type ExpandedImagePreview,
} from "./ExpandedImagePreview";
import type { EditedImage } from "./ImageAnnotationOverlay";
import { PierreEntryIcon } from "./PierreEntryIcon";
import { SnapShotContentsButton } from "./SnapShotAttachmentDetails";
import "./ComposerAttachmentStrip.css";
import { prepareVideoFirstFrame } from "../../lib/videoFirstFrame";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

function ComposerAttachmentUploadProgress({
  id,
  upload,
  fallback,
}: {
  id: string;
  upload: AttachmentUploadState | undefined;
  fallback?: string;
}) {
  return useAttachmentUploadProgress(id, upload) ?? fallback ?? null;
}

function ComposerImageFallback() {
  const gt = useGT();
  return (
    <span
      role="img"
      aria-label={gt`Image attachment`}
      className="flex size-full items-center justify-center p-3 text-secondary-label"
    >
      <ImageIcon aria-hidden="true" className="size-4" />
    </span>
  );
}

function ComposerVideoThumbnail({ file }: { file: File }) {
  const setVideo = (video: HTMLVideoElement | null) => {
    if (!video) return;
    return attachVideoThumbnail(video, file);
  };

  return (
    <video
      ref={setVideo}
      muted
      playsInline
      preload="metadata"
      aria-hidden="true"
      onLoadedMetadata={(event) => prepareVideoFirstFrame(event.currentTarget)}
      className="pointer-events-none absolute inset-0 size-full object-cover"
    />
  );
}

function SnapShotAttachmentFrame({
  animationId,
  animationSource,
  arrival,
  animateArrival,
  className,
  ...props
}: ComponentProps<"div"> & {
  readonly animationId?: string | undefined;
  readonly animationSource?: SnapShotSource | undefined;
  readonly arrival?: boolean | undefined;
  readonly animateArrival?: boolean | undefined;
}) {
  const frameRef = useRef<HTMLDivElement>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scrolls the mounted tile into view and registers it as the SnapShot animation destination
  useLayoutEffect(() => {
    const frame = frameRef.current;
    if (!frame || (!animationId && !arrival)) return;
    frame.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (!animationId) return;

    return scheduleSnapShotAnimationDestination(animationId, () =>
      setSnapShotAnimationDestination(animationId, frame, animationSource),
    );
  }, [animationId, animationSource, arrival]);

  return (
    <div
      ref={frameRef}
      className={cn(
        animateArrival &&
          !animationId &&
          "origin-center transition-[opacity,scale] duration-300 ease-drawer starting:scale-95 starting:opacity-0 motion-reduce:transition-none motion-reduce:starting:scale-100 motion-reduce:starting:opacity-100",
        className,
      )}
      {...props}
    />
  );
}

/** Image, SnapShot and video tiles above the composer editor. */
export function ComposerAttachmentMediaRow({
  images,
  expandedImages,
  preparingImages,
  videos,
  pendingSnapShotAnimations,
  pendingSnapShotIds,
  uncommittedSnapShotIds,
  nonPersistedImageIds,
  snapShotAnimations,
  supportsAttachmentUploads,
  maxFileAttachmentBytes,
  environmentId,
  attachmentDraftTarget,
  canOperateThread,
  onExpandImage,
  onCopySnapshot,
  onSaveImageEdit,
  onFileOpen,
  onRemoveImage,
  onRemoveFile,
}: {
  readonly images: ReadonlyArray<ComposerImageAttachment>;
  readonly expandedImages: ReadonlyArray<ComposerImageAttachment>;
  readonly preparingImages: ReadonlyArray<PreparingComposerImage>;
  readonly videos: ReadonlyArray<ComposerFileAttachment>;
  readonly pendingSnapShotAnimations: ReadonlyArray<PendingSnapShotAnimation>;
  readonly pendingSnapShotIds: ReadonlyArray<string>;
  readonly uncommittedSnapShotIds: ReadonlyArray<string>;
  readonly nonPersistedImageIds: ReadonlyArray<string>;
  readonly snapShotAnimations: boolean;
  readonly supportsAttachmentUploads: boolean;
  readonly maxFileAttachmentBytes: number | null;
  readonly environmentId: EnvironmentId;
  readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperateThread: boolean;
  readonly onCopySnapshot: (imageId: string) => Promise<void>;
  readonly onSaveImageEdit: (imageId: string, file: File) => Promise<EditedImage | null>;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly onFileOpen: (attachment: ChatFileAttachment) => void;
  readonly onRemoveImage: (imageId: string) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  const pendingSnapShotIdSet = new Set(pendingSnapShotIds);
  const nonPersistedImageIdSet = new Set(nonPersistedImageIds);
  return (
    <div data-composer-media-row="">
      {/* A preparing image renders through the same chip, keyed by the id its compressed image
          takes, so the thumbnail element survives the swap. */}
      {[
        ...expandedImages.map((image) => ({ image, ready: image })),
        ...preparingImages.map((image) => ({ image, ready: null })),
      ]
        .map(({ image, ready }) => {
          const upload =
            ready && supportsAttachmentUploads ? uploadsByImageId[image.id] : undefined;
          const source = ready?.source;
          const snapShot = source?.kind === "snap-shot" ? source : null;
          const snapShotAnimationPending = snapShot !== null && pendingSnapShotIdSet.has(image.id);
          const snapShotArrival =
            snapShot !== null && shouldAnimateSnapShotArrival(snapShot.capturedAt);
          const label = snapShot ? snapShot.appName : image.name;
          const thumbnail = (
            <span data-composer-chip-thumb="">
              {!ready || ready.previewUrl ? (
                <ComposerImageThumbnail
                  file={image.file}
                  alt={image.name}
                  className="size-full object-cover"
                  fallback={
                    ready && isHeicImageFile({ name: ready.name, type: ready.mimeType }) ? (
                      <AttachmentImage
                        name={ready.name}
                        mimeType={ready.mimeType}
                        src={ready.previewUrl}
                        alt=""
                        className="size-full object-cover"
                      />
                    ) : (
                      <ComposerImageFallback />
                    )
                  }
                />
              ) : (
                <ComposerImageFallback />
              )}
            </span>
          );
          const status =
            !ready || upload?.status === "uploading" ? (
              <span data-composer-chip-meta="">
                {upload?.status === "uploading" ? (
                  <ComposerAttachmentUploadProgress id={image.id} upload={upload} />
                ) : (
                  gt({
                    context: "attachment status while an image is being processed",
                  })`Preparing`
                )}
              </span>
            ) : null;
          return (
            <SnapShotAttachmentFrame
              key={image.id}
              data-chat-composer-expanded-image="true"
              data-composer-chip=""
              data-composer-chip-kind={snapShot ? "snapshot" : "image"}
              aria-hidden={snapShotAnimationPending || undefined}
              inert={snapShotAnimationPending || undefined}
              arrival={snapShotArrival}
              animateArrival={snapShotAnimations && !snapShotAnimationPending && snapShotArrival}
              animationId={snapShotAnimationPending ? image.id : undefined}
              animationSource={snapShotAnimationPending ? (snapShot ?? undefined) : undefined}
              className={cn(snapShotAnimationPending && "invisible")}
            >
              {!ready || ready.previewUrl ? (
                <button
                  type="button"
                  data-composer-chip-open=""
                  className={cn(ready && "cursor-zoom-in")}
                  aria-label={gt`Preview ${{ name: image.name }}`}
                  disabled={!ready}
                  onClick={() => {
                    const preview = buildExpandedImagePreview(
                      images,
                      image.id,
                      onCopySnapshot,
                      onSaveImageEdit,
                    );
                    if (!preview) return;
                    onExpandImage(preview);
                  }}
                >
                  {thumbnail}
                  <span data-composer-chip-name="" dir={textDirection(label)}>
                    {label}
                  </span>
                  {status}
                </button>
              ) : (
                <span data-composer-chip-open="">
                  {thumbnail}
                  <span data-composer-chip-name="" dir={textDirection(label)}>
                    {label}
                  </span>
                  {status}
                </span>
              )}
              {snapShot ? (
                <SnapShotContentsButton
                  source={snapShot}
                  onCopySnapshot={ready ? () => onCopySnapshot(ready.id) : undefined}
                />
              ) : null}
              {nonPersistedImageIdSet.has(image.id) && (
                <SharedTooltipTrigger
                  render={
                    <span
                      role="img"
                      data-composer-chip-warning=""
                      aria-label={gt`Draft attachment may not persist`}
                    >
                      <CircleAlertIcon aria-hidden="true" />
                    </span>
                  }
                  label={
                    <>
                      <T>
                        Draft attachment could not be saved locally and may be lost on navigation.
                      </T>
                    </>
                  }
                />
              )}
              {ready && upload?.status === "failed" && (
                <SharedTooltipTrigger
                  render={
                    <Button
                      variant="ghost"
                      size="icon-xs"
                      onClick={() =>
                        retryAttachmentUpload({
                          environmentId,
                          image: ready,
                          draftTarget: attachmentDraftTarget,
                        })
                      }
                      disabled={!canOperateThread}
                      aria-label={gt`Retry upload for ${{ name: image.name }}`}
                    />
                  }
                  label={attachmentUploadFailureText(upload, messages)}
                >
                  <RefreshIcon />
                </SharedTooltipTrigger>
              )}
              <Button
                variant="ghost"
                size="icon-xs"
                data-composer-chip-remove=""
                onClick={() => onRemoveImage(image.id)}
                aria-label={gt`Remove ${{ name: image.name }}`}
              >
                <XIcon />
              </Button>
            </SnapShotAttachmentFrame>
          );
        })
        .concat(
          uncommittedSnapShotIds.map((captureId) => (
            <SnapShotAttachmentFrame
              key={captureId}
              aria-hidden="true"
              data-composer-chip=""
              data-composer-chip-kind="snapshot"
              animationId={captureId}
              animationSource={
                pendingSnapShotAnimations.find((capture) => capture.id === captureId)?.source
              }
              className="invisible"
            />
          )),
        )}
      {videos.map((file) => {
        const fileCanUpload =
          supportsAttachmentUploads &&
          fileFitsUploadLimit(file, maxFileAttachmentBytes, environmentId);
        const upload = fileCanUpload ? uploadsByImageId[file.id] : undefined;
        return (
          <div key={file.id} data-composer-chip="" data-composer-chip-kind="video">
            <button
              type="button"
              data-composer-chip-open=""
              className="cursor-zoom-in"
              aria-label={gt`Play ${{ name: file.name }}`}
              onClick={() => {
                if (file.file !== null) {
                  const preview = buildExpandedImagePreview([file], file.id);
                  if (preview) onExpandImage(preview);
                  return;
                }
                if (!file.uploadedAttachmentId) return;
                onFileOpen({ ...file, id: file.uploadedAttachmentId });
              }}
            >
              <span data-composer-chip-thumb="">
                {file.file && <ComposerVideoThumbnail file={file.file} />}
                <PlayIcon aria-hidden="true" />
              </span>
              <span data-composer-chip-name="" dir={textDirection(file.name)}>
                {file.name}
              </span>
              {upload?.status === "uploading" && (
                <span data-composer-chip-meta="">
                  <ComposerAttachmentUploadProgress id={file.id} upload={upload} />
                </span>
              )}
            </button>
            {upload?.status === "failed" && (
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() =>
                      retryAttachmentUpload({
                        environmentId,
                        image: file,
                        draftTarget: attachmentDraftTarget,
                      })
                    }
                    disabled={!canOperateThread}
                    aria-label={gt`Retry upload for ${{ name: file.name }}`}
                  />
                }
                label={attachmentUploadFailureText(upload, messages)}
              >
                <RefreshIcon />
              </SharedTooltipTrigger>
            )}
            <Button
              variant="ghost"
              size="icon-xs"
              data-composer-chip-remove=""
              onClick={() => onRemoveFile(file.id)}
              aria-label={gt`Remove ${{ name: file.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

/** Non-media file attachments, listed under the media row. */
export function ComposerAttachmentFileList({
  files,
  resolvedTheme,
  supportsAttachmentUploads,
  maxFileAttachmentBytes,
  fileStagingLimit,
  environmentId,
  attachmentDraftTarget,
  canOperateThread,
  onPreviewFile,
  onRemoveFile,
}: {
  readonly files: ReadonlyArray<ComposerFileAttachment>;
  readonly resolvedTheme: "light" | "dark";
  readonly supportsAttachmentUploads: boolean;
  readonly maxFileAttachmentBytes: number | null;
  readonly fileStagingLimit: number | null;
  readonly environmentId: EnvironmentId;
  readonly attachmentDraftTarget: ScopedThreadRef | DraftId;
  readonly canOperateThread: boolean;
  readonly onPreviewFile: (fileId: string) => void;
  readonly onRemoveFile: (fileId: string) => void;
}) {
  const gt = useGT();
  const messages = useMessages();
  const locale = useFormattingLocale();
  const uploadsByImageId = useAttachmentUploadStore((state) => state.uploadsByImageId);
  return (
    <div data-composer-file-list="">
      {files.map((file) => {
        const fileCanUpload =
          supportsAttachmentUploads &&
          fileFitsUploadLimit(file, maxFileAttachmentBytes, environmentId);
        const upload = fileCanUpload ? uploadsByImageId[file.id] : undefined;
        const needsReattach = composerFileNeedsReattach(file);
        const duration = voiceMessageDuration(file);
        if (duration !== null && !needsReattach && upload?.status !== "failed") {
          return (
            <div key={file.id} data-composer-chip="" data-composer-chip-kind="voice">
              <InlineAudioPreview
                name={file.name}
                voiceDuration={duration}
                file={file.file}
                environmentId={file.uploadEnvironmentId ?? environmentId}
                resource={
                  !file.file && file.uploadedAttachmentId
                    ? {
                        _tag: "attachment",
                        attachmentId: file.uploadedAttachmentId,
                        fileName: file.name,
                        mimeType: file.mimeType,
                        disposition: "inline",
                      }
                    : undefined
                }
                onOpen={() => onPreviewFile(file.id)}
                onRemove={() => onRemoveFile(file.id)}
              />
            </div>
          );
        }
        const canReattachFile = fileStagingLimit !== null && file.sizeBytes <= fileStagingLimit;
        return (
          <div
            key={file.id}
            data-composer-chip=""
            data-composer-chip-kind="file"
            data-composer-chip-stale={needsReattach || undefined}
          >
            <button
              type="button"
              data-composer-chip-open=""
              disabled={needsReattach}
              onClick={() => onPreviewFile(file.id)}
            >
              <span data-composer-chip-icon="">
                <PierreEntryIcon pathValue={file.name} kind="file" theme={resolvedTheme} />
              </span>
              <span data-composer-chip-name="" dir={textDirection(file.name)}>
                {file.name}
              </span>
            </button>
            <span data-composer-chip-meta="">
              {needsReattach ? (
                canReattachFile ? (
                  gt`Attach again`
                ) : (
                  gt`Remove to send`
                )
              ) : upload?.status === "uploading" ? (
                <ComposerAttachmentUploadProgress
                  id={file.id}
                  upload={upload}
                  fallback={formatAttachmentSize(file.sizeBytes, messages, locale)}
                />
              ) : (
                formatAttachmentSize(file.sizeBytes, messages, locale)
              )}
            </span>
            {!needsReattach && upload?.status === "failed" ? (
              <SharedTooltipTrigger
                render={
                  <Button
                    variant="ghost"
                    size="icon-xs"
                    onClick={() =>
                      retryAttachmentUpload({
                        environmentId,
                        image: file,
                        draftTarget: attachmentDraftTarget,
                      })
                    }
                    disabled={!canOperateThread}
                    aria-label={gt`Retry upload for ${{ name: file.name }}`}
                  />
                }
                label={attachmentUploadFailureText(upload, messages)}
              >
                <RefreshIcon />
              </SharedTooltipTrigger>
            ) : null}
            <Button
              variant="ghost"
              size="icon-xs"
              data-composer-chip-remove=""
              onClick={() => onRemoveFile(file.id)}
              aria-label={gt`Remove ${{ name: file.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

export function ComposerFilePreviewDialog({
  file,
  onRemove,
  onPreviewFileIdChange,
}: {
  readonly file: ComposerFileAttachment;
  readonly onRemove: (fileId: string) => void;
  readonly onPreviewFileIdChange: (fileId: string | null) => void;
}) {
  const gt = useGT();
  const onClose = () => onPreviewFileIdChange(null);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogPopup
        {...composerFloatingLayerProps}
        className="h-[min(85vh,52rem)] max-w-4xl overflow-hidden"
        showCloseButton={false}
      >
        <DialogTitle className="sr-only">{file.name}</DialogTitle>
        <AttachmentFilePreview
          key={file.id}
          name={file.name}
          mimeType={file.mimeType}
          sizeBytes={file.sizeBytes}
          file={file.file}
          origin={gt({ context: "where an attachment comes from: the unsent message" })`Draft`}
          {...(file.uploadedAttachmentId && file.uploadEnvironmentId
            ? {
                asset: {
                  environmentId: file.uploadEnvironmentId,
                  attachmentId: file.uploadedAttachmentId,
                },
              }
            : {})}
          onRemove={() => {
            onRemove(file.id);
            onClose();
          }}
          onClose={onClose}
        />
      </DialogPopup>
    </Dialog>
  );
}

/** Thumbnails beside the single-line prompt while the composer rests. */
export function ComposerRestingImagePreviews({
  images,
  allImages,
  resolvedTheme,
  onExpandImage,
  onCopySnapshot,
  onSaveImageEdit,
  onShowMore,
}: {
  readonly images: ReadonlyArray<ComposerImageAttachment>;
  readonly allImages: ReadonlyArray<ComposerImageAttachment>;
  readonly resolvedTheme: "light" | "dark";
  readonly onCopySnapshot: (imageId: string) => Promise<void>;
  readonly onSaveImageEdit: (imageId: string, file: File) => Promise<EditedImage | null>;
  readonly onExpandImage: (preview: ExpandedImagePreview) => void;
  readonly onShowMore: () => void;
}) {
  const gt = useGT();
  const counts = getRestingComposerImagePreviewCounts(images.length);
  const visibleImages = images.slice(0, counts.visibleCount);
  return (
    <div data-chat-composer-resting-images="true" className="flex shrink-0 items-center gap-1 ps-1">
      {visibleImages.map((image) => (
        <button
          key={image.id}
          type="button"
          className="relative size-7 shrink-0 cursor-zoom-in overflow-hidden rounded-md bg-foreground/5"
          aria-label={gt`Preview ${{ name: image.name }}`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => {
            const preview = buildExpandedImagePreview(
              allImages,
              image.id,
              onCopySnapshot,
              onSaveImageEdit,
            );
            if (preview) onExpandImage(preview);
          }}
        >
          {image.previewUrl ? (
            <ComposerImageThumbnail
              file={image.file}
              alt=""
              className="size-full object-cover"
              fallback={
                isHeicImageFile({ name: image.name, type: image.mimeType }) ? (
                  <AttachmentImage
                    name={image.name}
                    mimeType={image.mimeType}
                    src={image.previewUrl}
                    alt=""
                    className="size-full object-cover"
                  />
                ) : (
                  <PierreEntryIcon
                    pathValue={image.name}
                    kind="file"
                    theme={resolvedTheme}
                    className="m-auto size-3.5"
                  />
                )
              }
            />
          ) : (
            <PierreEntryIcon
              pathValue={image.name}
              kind="file"
              theme={resolvedTheme}
              className="m-auto size-3.5"
            />
          )}
        </button>
      ))}
      {counts.overflowCount > 0 ? (
        <button
          type="button"
          className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-md bg-foreground/5 font-medium text-muted-foreground text-xs tabular-nums outline-none hover:bg-foreground/8 focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring"
          aria-label={gt`${plural(
            { count: counts.overflowCount },
            {
              one: part`Show ${{ count: counts.overflowCount }} more image attachment`,
              other: part`Show ${{ count: counts.overflowCount }} more image attachments`,
            },
          )}`}
          onPointerDown={(event) => event.preventDefault()}
          onClick={onShowMore}
        >
          +{counts.overflowCount}
        </button>
      ) : null}
    </div>
  );
}

/** Attachments of the queued message being edited; they are already uploaded. */
export function ComposerQueuedAttachmentRow({
  attachments,
  environmentId,
  onOpen,
  onRemove,
}: {
  readonly environmentId: EnvironmentId;
  readonly onOpen: (file: ChatFileAttachment) => void;
  readonly attachments: ReadonlyArray<{
    readonly attachment: ChatAttachment;
    readonly url: string | null;
  }>;
  readonly onRemove: (attachmentId: string) => void;
}) {
  const gt = useGT();
  return (
    <div data-composer-queued-row="">
      {attachments.map(({ attachment, url }) => {
        if (isQueuedFileAttachment(attachment)) {
          const duration = voiceMessageDuration(attachment);
          if (duration !== null) {
            return (
              <div key={attachment.id} data-composer-chip="" data-composer-chip-kind="voice">
                <InlineAudioPreview
                  name={attachment.name}
                  voiceDuration={duration}
                  environmentId={environmentId}
                  resource={{
                    _tag: "attachment",
                    attachmentId: attachment.id,
                    fileName: attachment.name,
                    mimeType: attachment.mimeType,
                    disposition: "inline",
                  }}
                  onOpen={() => onOpen(attachment)}
                  onRemove={() => onRemove(attachment.id)}
                />
              </div>
            );
          }
        }
        const image = attachment.type === "image" && url;
        return (
          <div
            key={attachment.id}
            data-composer-chip=""
            data-composer-chip-kind={image ? "image" : "file"}
          >
            <span data-composer-chip-open="">
              {image ? (
                <span data-composer-chip-thumb="">
                  <img src={url} alt="" className="size-full object-cover" />
                </span>
              ) : (
                <span data-composer-chip-icon="">
                  <FileIcon aria-hidden="true" />
                </span>
              )}
              <span data-composer-chip-name="" dir={textDirection(attachment.name)}>
                {attachment.name}
              </span>
            </span>
            <Button
              variant="ghost"
              size="icon-xs"
              data-composer-chip-remove=""
              onClick={() => onRemove(attachment.id)}
              aria-label={gt`Remove ${{ name: attachment.name }}`}
            >
              <XIcon />
            </Button>
          </div>
        );
      })}
    </div>
  );
}

const CHIP_SELECTOR = "[data-composer-chip]";
const CHIP_HIDDEN = "data-composer-chip-folded";

/**
 * What the person added to the prompt: one row of chips above the text. Chips that would start a
 * second row fold into a "+N" chip, which opens every chip; the person's last focus stays usable
 * because folded chips leave the tab order with their layout.
 */
export function ComposerAttachmentZone({
  children,
  inert,
}: {
  readonly children: ReactNode;
  readonly inert?: boolean | undefined;
}) {
  const gt = useGT();
  const [zone, setZone] = useState<HTMLDivElement | null>(null);
  const [folded, setFolded] = useState(0);
  const [expanded, setExpanded] = useState(false);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- measures which chips fit the first row in the DOM via ResizeObserver and MutationObserver
  useLayoutEffect(() => {
    if (!zone) return;
    const measure = () => {
      const chips = Array.from(zone.querySelectorAll<HTMLElement>(CHIP_SELECTOR)).filter(
        (chip) => chip.parentElement?.closest(CHIP_SELECTOR) === null,
      );
      const toggle = zone.querySelector<HTMLElement>("[data-composer-chip-toggle]");
      for (const chip of chips) chip.removeAttribute(CHIP_HIDDEN);
      if (chips.length === 0 || !toggle) {
        setFolded(0);
        return;
      }
      toggle.hidden = true;
      const firstTop = chips[0]!.offsetTop;
      let fit = chips.findIndex((chip) => chip.offsetTop !== firstTop);
      if (fit === -1) {
        setFolded(0);
        return;
      }
      toggle.hidden = false;
      if (expanded) {
        setFolded(chips.length - fit);
        return;
      }
      for (const chip of chips.slice(fit)) chip.setAttribute(CHIP_HIDDEN, "");
      while (fit > 1 && toggle.offsetTop !== firstTop) {
        fit -= 1;
        chips[fit]!.setAttribute(CHIP_HIDDEN, "");
      }
      setFolded(chips.length - fit);
    };
    measure();
    const stopObserving = observeResize([zone], measure);
    const mutations = new MutationObserver(measure);
    mutations.observe(zone, { childList: true, subtree: true });
    return () => {
      stopObserving();
      mutations.disconnect();
    };
  }, [zone, expanded]);

  return (
    <div
      ref={setZone}
      data-composer-attachments=""
      data-expanded={expanded || undefined}
      inert={inert || undefined}
    >
      {children}
      <button
        type="button"
        data-composer-chip-toggle=""
        hidden={folded === 0}
        aria-expanded={expanded}
        aria-label={
          expanded
            ? gt`Show fewer attachments`
            : gt`${plural(
                { count: folded },
                {
                  one: part`Show ${{ count: folded }} more attachment`,
                  other: part`Show ${{ count: folded }} more attachments`,
                },
              )}`
        }
        onPointerDown={(event) => event.preventDefault()}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? <ChevronUpIcon aria-hidden="true" /> : `+${folded}`}
      </button>
    </div>
  );
}

// Kept outside the composer footer: on mobile the picker blurs the editor and the
// footer unmounts, and a detached input never delivers its change event.
export function ComposerAttachInput({
  ref,
  onPickFiles,
}: {
  readonly ref: Ref<HTMLInputElement>;
  readonly onPickFiles: (files: File[]) => void;
}) {
  return (
    <input
      ref={ref}
      type="file"
      multiple
      className="hidden"
      onChange={(event) => {
        const files = Array.from(event.currentTarget.files ?? []);
        event.currentTarget.value = "";
        onPickFiles(files);
      }}
    />
  );
}

export function ComposerAttachButton({
  onOpenPicker,
  onPickFolder,
}: {
  readonly onOpenPicker: () => void;
  /** Present when a folder can be attached; the button then opens a Files / Folder menu. */
  readonly onPickFolder?: (() => void) | undefined;
}) {
  const gt = useGT();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [menuSurfaceStyle, setMenuSurfaceStyle] = useState<CSSProperties>({});
  const icon = <PlusIcon aria-hidden="true" />;
  if (onPickFolder === undefined) {
    return (
      <SharedTooltipTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onPointerDown={(event) => event.preventDefault()}
            onClick={onOpenPicker}
            aria-label={gt`Attach files`}
          />
        }
        label={
          <>
            <T>Attach files</T>
          </>
        }
      >
        {icon}
      </SharedTooltipTrigger>
    );
  }
  return (
    <Menu
      onOpenChange={(open) => {
        if (open && triggerRef.current) {
          setMenuSurfaceStyle(readComposerSurfaceStyle(triggerRef.current) as CSSProperties);
        }
      }}
    >
      <SharedTooltipTrigger
        render={
          <MenuTrigger
            ref={triggerRef}
            data-composer-attach-trigger=""
            render={
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={gt`Attach files or a folder`}
              />
            }
          />
        }
        label={
          <>
            <T>Attach files or a folder</T>
          </>
        }
      >
        {icon}
      </SharedTooltipTrigger>
      {/* Opens where the / @ $ # picker does: the top of the composer card (ComposerCommandMenu.css). */}
      <MenuPopup
        anchor={() =>
          triggerRef.current?.closest('[data-chat-composer-main-surface="true"]') ?? null
        }
        side="top"
        align="start"
        sideOffset={0}
        collisionAvoidance={{ side: "none" }}
        data-composer-attach-menu=""
        style={menuSurfaceStyle}
        {...composerFloatingLayerProps}
      >
        <MenuItem onClick={onOpenPicker}>
          <FileIcon aria-hidden="true" />
          <T context="attach menu item, opens a file picker">Files…</T>
        </MenuItem>
        <MenuItem onClick={onPickFolder}>
          <FolderIcon aria-hidden="true" />
          <T context="attach menu item, opens a folder picker">Folder…</T>
        </MenuItem>
      </MenuPopup>
    </Menu>
  );
}
