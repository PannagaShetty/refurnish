import * as Schema from "effect/Schema";
import { useGT } from "gt-react";
import { type KeyboardEvent, type PointerEvent, useRef, useState } from "react";

import { registerBottomDock, useBottomDockEnabled } from "../bottomDock";
import { getLocalStorageItem, setLocalStorageItem } from "../hooks/useLocalStorage";

const HEIGHT_STORAGE_KEY = "refurnish:bottom-dock-height";
const HEIGHT_PROPERTY = "--bottom-dock-height";
const DEFAULT_FRACTION = 0.4;
const MIN_FRACTION = 0.15;
const MAX_FRACTION = 0.85;
const KEYBOARD_STEP = 0.02;

function clampFraction(value: number) {
  return Math.min(MAX_FRACTION, Math.max(MIN_FRACTION, value));
}

function readStoredFraction() {
  try {
    return clampFraction(
      getLocalStorageItem(HEIGHT_STORAGE_KEY, Schema.Finite) ?? DEFAULT_FRACTION,
    );
  } catch {
    return DEFAULT_FRACTION;
  }
}

function storeFraction(fraction: number) {
  try {
    setLocalStorageItem(HEIGHT_STORAGE_KEY, fraction, Schema.Finite);
  } catch (error) {
    console.error("Could not persist bottom dock height.", error);
  }
}

/** Where the right panel renders while it docks below the sidebar and the chat. */
export function BottomDock() {
  return useBottomDockEnabled() ? <BottomDockFrame /> : null;
}

function BottomDockFrame() {
  const gt = useGT();
  const [initialFraction] = useState(readStoredFraction);
  const fraction = useRef(initialFraction);
  const [ariaFraction, setAriaFraction] = useState(initialFraction);
  // The height lives on the sidebar wrapper so the sidebar and the chat make room for it.
  // Created once: re-attaching would unregister the dock and remount the panel inside it.
  const [attachDock] = useState(() => (element: HTMLDivElement) => {
    const wrapper = element.parentElement;
    wrapper?.style.setProperty(HEIGHT_PROPERTY, `${fraction.current * 100}dvh`);
    registerBottomDock(element);
    return () => {
      registerBottomDock(null);
      wrapper?.style.removeProperty(HEIGHT_PROPERTY);
    };
  });

  const apply = (element: HTMLElement, next: number) => {
    fraction.current = clampFraction(next);
    element
      .closest("[data-bottom-dock]")
      ?.parentElement?.style.setProperty(HEIGHT_PROPERTY, `${fraction.current * 100}dvh`);
  };
  const commit = () => {
    storeFraction(fraction.current);
    setAriaFraction(fraction.current);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const view = event.currentTarget.ownerDocument.defaultView ?? window;
    apply(event.currentTarget, (view.innerHeight - event.clientY) / view.innerHeight);
  };
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    event.currentTarget.releasePointerCapture(event.pointerId);
    commit();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step =
      event.key === "ArrowUp" ? KEYBOARD_STEP : event.key === "ArrowDown" ? -KEYBOARD_STEP : 0;
    if (step === 0) return;
    event.preventDefault();
    apply(event.currentTarget, fraction.current + step);
    commit();
  };

  return (
    <div ref={attachDock} data-bottom-dock="">
      <div
        role="separator"
        aria-label={gt`Resize workspace panel`}
        aria-orientation="horizontal"
        aria-valuemin={MIN_FRACTION * 100}
        aria-valuemax={MAX_FRACTION * 100}
        aria-valuenow={Math.round(ariaFraction * 100)}
        tabIndex={0}
        data-bottom-dock-handle=""
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onKeyDown={onKeyDown}
        onDoubleClick={(event) => {
          apply(event.currentTarget, DEFAULT_FRACTION);
          commit();
        }}
      />
    </div>
  );
}
