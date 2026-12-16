import { READ_ALOUD_SPEEDS } from "@t3tools/contracts";
import { useEffect, useState, useSyncExternalStore } from "react";
import { useGT } from "gt-react";
import {
  ArrowDownIcon,
  ArrowUpIcon,
  AudioLinesIcon,
  PauseIcon,
  PlayIcon,
  SquareIcon,
} from "~/classicIcons";
import { useFormattingLocale } from "~/i18n/I18nProvider";
import { updateClientSettings, useClientSettings } from "../../hooks/useSettings";
import { readAloudController } from "../../speech/readAloud";
import {
  readAloudAway,
  returnToReadAloud,
  subscribeReadAloudAway,
} from "../../speech/readAloudHighlight";
import { Button } from "../ui/button";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { Tooltip, TooltipPopup, TooltipTrigger } from "../ui/tooltip";
import type { ComposerBannerStackItem } from "./ComposerBannerStack";
import { VoiceWaveform } from "./VoiceInputPill";

/**
 * Read aloud as a state of the composer's activity pill, while a reply is read: what it is doing,
 * how loud, how fast, and how to pause, jump back to it or stop.
 */
export function useReadAloudStatusItem(): ComposerBannerStackItem | null {
  const gt = useGT();
  const speedFormat = new Intl.NumberFormat(useFormattingLocale());
  const state = useSyncExternalStore(
    readAloudController.subscribe,
    readAloudController.getSnapshot,
  );
  const away = useSyncExternalStore(subscribeReadAloudAway, readAloudAway);
  const settings = useClientSettings((value) => value.readAloud);
  const shown =
    state.status === "loading" || state.status === "playing" || state.status === "paused";
  const [level, setLevel] = useState(0);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Follows the playing audio's loudness, which only the player reports.
  useEffect(() => (shown ? readAloudController.subscribeLevel(setLevel) : undefined), [shown]);
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- Holds a document listener that pauses reading when a page video or audio starts.
  useEffect(() => {
    if (!shown) return;
    // Media events do not bubble, so only a capture listener hears every page video start.
    // The read-aloud audio is never in the document, so it does not pause itself.
    const pauseForMedia = () => readAloudController.pause();
    document.addEventListener("play", pauseForMedia, true);
    return () => document.removeEventListener("play", pauseForMedia, true);
  }, [shown]);
  if (!shown) return null;
  const paused = state.status === "paused";
  const toggle = paused ? gt`Resume reading` : gt`Pause reading`;
  return {
    id: "read-aloud",
    variant: "default",
    live: true,
    pillSlot: "read-aloud",
    toolbarLabel: gt`Read aloud`,
    icon: <AudioLinesIcon />,
    leading: (
      <BarButton
        label={toggle}
        onClick={() => (paused ? void readAloudController.resume() : readAloudController.pause())}
      >
        {paused ? <PlayIcon className="fill-current" /> : <PauseIcon className="fill-current" />}
      </BarButton>
    ),
    title:
      state.status === "loading" ? gt`Preparing to read` : paused ? gt`Paused` : gt`Reading aloud`,
    actions: (
      <>
        {away ? (
          <Button type="button" size="xs" variant="ghost" onClick={returnToReadAloud}>
            {away === "above" ? <ArrowUpIcon /> : <ArrowDownIcon />}
            {gt`Jump to current`}
          </Button>
        ) : null}
        <span data-read-aloud-waveform="">
          <VoiceWaveform level={paused ? 0 : level} />
        </span>
        {/* As wide as the widest speed, so picking one never moves the waveform. */}
        <span data-read-aloud-speed="">
          <Select
            value={String(settings.speed)}
            onValueChange={(value) => {
              const speed = Number(value);
              void updateClientSettings({ readAloud: { ...settings, speed } });
              void readAloudController.setSpeed(speed);
            }}
          >
            <SelectTrigger size="compact" variant="ghost" aria-label={gt`Read-aloud speed`}>
              <SelectValue>{speedFormat.format(settings.speed)}×</SelectValue>
            </SelectTrigger>
            <SelectPopup>
              {READ_ALOUD_SPEEDS.map((speed) => (
                <SelectItem key={speed} value={String(speed)}>
                  {speedFormat.format(speed)}×
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </span>
        <BarButton label={gt`Stop reading`} onClick={() => readAloudController.stop()}>
          <SquareIcon className="fill-current" />
        </BarButton>
      </>
    ),
  };
}

function BarButton(props: {
  readonly label: string;
  readonly onClick: () => void;
  readonly children: React.ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={props.label}
            onClick={props.onClick}
          >
            {props.children}
          </Button>
        }
      />
      <TooltipPopup>{props.label}</TooltipPopup>
    </Tooltip>
  );
}
