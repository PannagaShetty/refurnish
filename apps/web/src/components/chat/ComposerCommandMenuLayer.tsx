import {
  type CSSProperties,
  type ReactNode,
  useDeferredValue,
  useLayoutEffect,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { observeResize } from "~/lib/observeResize";
import { usePortalContainer } from "../ui/portal-container";

type ComposerCommandMenuPosition = {
  bottom: number;
  left: number;
  maxHeight: number;
  width: number;
  surface: ComposerSurfaceStyle;
};

type ComposerSurfaceStyle = {
  "--composer-picker-surface"?: string;
  "--composer-picker-outline"?: string;
  "--composer-picker-highlight"?: string;
};

const SURFACE_VARS = [
  ["--composer-picker-surface", "--chat-composer-glass-surface"],
  ["--composer-picker-outline", "--chat-composer-contrast-outline"],
  ["--composer-picker-highlight", "--chat-composer-highlight"],
] as const;

/**
 * The composer card's glass and outline, resolved for the current theme. A portaled layer sits
 * outside the composer shell that defines them, so it carries them as runtime variables.
 */
export function readComposerSurfaceStyle(element: Element): ComposerSurfaceStyle {
  const view = element.ownerDocument.defaultView ?? window;
  const computed = view.getComputedStyle(element);
  const style: ComposerSurfaceStyle = {};
  for (const [target, source] of SURFACE_VARS) {
    const value = computed.getPropertyValue(source).trim();
    if (value) style[target] = value;
  }
  return style;
}

function surfaceStylesEqual(a: ComposerSurfaceStyle, b: ComposerSurfaceStyle): boolean {
  return SURFACE_VARS.every(([target]) => a[target] === b[target]);
}

function composerCommandMenuPositionsEqual(
  a: ComposerCommandMenuPosition,
  b: ComposerCommandMenuPosition,
): boolean {
  return (
    a.bottom === b.bottom &&
    a.left === b.left &&
    a.maxHeight === b.maxHeight &&
    a.width === b.width &&
    surfaceStylesEqual(a.surface, b.surface)
  );
}

/** Mounts the layer one deferred render after `open` turns true, so the keystroke that opened it paints first. */
export function DeferredComposerCommandMenuLayer({
  open,
  ...props
}: Parameters<typeof ComposerCommandMenuLayer>[0] & { open: boolean }) {
  const mounted = useDeferredValue(open, false);
  return open && mounted ? <ComposerCommandMenuLayer {...props} /> : null;
}

export function ComposerCommandMenuLayer(props: {
  anchor: HTMLElement | null;
  children: ReactNode;
  /** Keeps the 96px floor past the window top: the stash then loses its header, not its entries. */
  canOverflowTop?: boolean;
  /** Sits flush on the card's top edge at its full width, as the top of the same surface. */
  attached?: boolean;
}) {
  const { anchor, canOverflowTop = false, attached = false } = props;
  const [position, setPosition] = useState<ComposerCommandMenuPosition | null>(null);
  const portalContainer = usePortalContainer();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- positions the menu from the composer's DOM rect, tracking window resize, scroll and ancestor resizes
  useLayoutEffect(() => {
    if (!anchor) return;
    // A thread pop-out shows the composer in another window than the one running this code.
    const view = anchor.ownerDocument.defaultView ?? window;

    const updatePosition = () => {
      const form = anchor.closest<HTMLElement>('[data-chat-composer-form="true"]');
      const mainSurface = form?.querySelector<HTMLElement>(
        '[data-chat-composer-main-surface="true"]',
      );
      const rect = (mainSurface ?? form ?? anchor).getBoundingClientRect();
      const rootFontSizePx =
        Number.parseFloat(view.getComputedStyle(view.document.documentElement).fontSize) || 16;
      const drawerInsetRem = Number.parseFloat(
        view.getComputedStyle(form ?? anchor).getPropertyValue("--chat-composer-drawer-inset"),
      );
      const drawerInset = attached ? 0 : drawerInsetRem * rootFontSizePx;
      const width = rect.width - drawerInset * 2;
      if (width <= 0) {
        setPosition(null);
        return;
      }
      const composerOverlap = attached ? 0 : rootFontSizePx + 1;
      const spaceAbove = rect.top + composerOverlap;
      const bottom = view.innerHeight - spaceAbove;
      const floorHeight = Math.max(96, spaceAbove - 24);
      const maxHeight = canOverflowTop ? floorHeight : Math.min(floorHeight, view.innerHeight);
      const next = {
        // With too little room above, the menu slides down over the composer instead of past the window top.
        bottom: canOverflowTop ? bottom : Math.min(bottom, view.innerHeight - maxHeight),
        left: rect.left + drawerInset,
        maxHeight,
        width,
        surface: attached ? readComposerSurfaceStyle(form ?? anchor) : {},
      };
      setPosition((current) =>
        current && composerCommandMenuPositionsEqual(current, next) ? current : next,
      );
    };

    updatePosition();
    view.addEventListener("resize", updatePosition);
    view.addEventListener("scroll", updatePosition, true);

    const observed: Element[] = [anchor];
    for (let element = anchor.parentElement; element; element = element.parentElement) {
      observed.push(element);
    }
    const stopObserving = observeResize(observed, updatePosition);
    // A theme switch changes the card's colors without resizing anything.
    const themeObserver = new MutationObserver(updatePosition);
    if (attached) {
      themeObserver.observe(view.document.documentElement, {
        attributes: true,
        attributeFilter: ["class", "data-theme-id"],
      });
    }

    return () => {
      themeObserver.disconnect();
      stopObserving();
      view.removeEventListener("resize", updatePosition);
      view.removeEventListener("scroll", updatePosition, true);
    };
  }, [anchor, canOverflowTop, attached]);

  const shown = position !== null;
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- squares the card's top corners (ComposerCommandMenu.css) only while the attached layer is on screen
  useLayoutEffect(() => {
    if (!attached || !anchor || !shown) return;
    const mainSurface = anchor
      .closest<HTMLElement>('[data-chat-composer-form="true"]')
      ?.querySelector<HTMLElement>('[data-chat-composer-main-surface="true"]');
    if (!mainSurface) return;
    mainSurface.setAttribute("data-composer-picker-attached", "");
    return () => mainSurface.removeAttribute("data-composer-picker-attached");
  }, [anchor, attached, shown]);

  if (!anchor || !position) return null;

  return createPortal(
    // An open modal (such as a sheet at z-(--z-sheet)) marks the page aria-hidden; hide with it so z-50 can't paint over.
    <div
      className="pointer-events-auto fixed z-50 flex flex-col aria-hidden:hidden"
      data-composer-drawer-layer="true"
      style={{
        bottom: position.bottom,
        left: position.left,
        maxHeight: position.maxHeight,
        width: position.width,
        ...(position.surface as CSSProperties),
      }}
    >
      {props.children}
    </div>,
    portalContainer ?? document.body,
  );
}
