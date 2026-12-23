import { useGT } from "gt-react";
import { ChevronDownIcon } from "~/classicIcons";
import type { ReactNode } from "react";

import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Menu, MenuPopup, MenuRadioGroup, MenuRadioItem, MenuTrigger } from "../ui/menu";
import {
  PullRequestFilterOptionIcon,
  type PullRequestFilterOption,
} from "./PullRequestListFilters";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";

export function PullRequestCompactFilterMenu<Value extends string>({
  label,
  triggerIcon,
  triggerLabel,
  toolbar = false,
  small = false,
  iconOnly = false,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  triggerIcon?: ReactNode;
  triggerLabel?: string;
  /** A borderless text button in a list page's toolbar. */
  toolbar?: boolean;
  /** The toolbar button at the size of a panel's footer. */
  small?: boolean;
  /** Shows the picked option's icon alone, or the trigger's own where the options' say too little. */
  iconOnly?: boolean | "trigger";
  value: Value;
  options: ReadonlyArray<PullRequestFilterOption<Value>>;
  onChange: (value: Value) => void;
  className?: string;
}) {
  const gt = useGT();
  const current = options.find((option) => option.value === value) ?? options[0];
  if (!current) return null;
  return (
    <Menu>
      <MenuTrigger
        aria-label={
          triggerLabel || iconOnly ? gt`${{ label }}: ${{ value: current.label }}` : label
        }
        title={iconOnly ? gt`${{ label }}: ${{ value: current.label }}` : undefined}
        render={
          toolbar ? (
            <Button
              variant="ghost-muted"
              size={small ? (iconOnly ? "icon-xs" : "xs") : iconOnly ? "icon-sm" : "sm"}
            />
          ) : (
            <Button variant="ghost-muted" size="sm" />
          )
        }
        className={cn("min-w-0", className)}
      >
        {iconOnly === "trigger" ? (
          triggerIcon
        ) : iconOnly ? (
          <current.Icon aria-hidden className="size-4" />
        ) : triggerLabel ? (
          <>
            {triggerIcon}
            <span>{triggerLabel}</span>
          </>
        ) : (
          <>
            <span className="truncate">{current.label}</span>
            <ChevronDownIcon aria-hidden className="size-3 shrink-0 text-muted-foreground/70" />
          </>
        )}
      </MenuTrigger>
      <MenuPopup align="start" side="bottom">
        <MenuRadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
          {options.map((option) => {
            const item = (
              <MenuRadioItem
                key={option.value}
                value={option.value}
                disabled={option.unavailable !== undefined}
                className="data-disabled:pointer-events-auto"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <PullRequestFilterOptionIcon option={option} />
                  {option.label}
                </span>
              </MenuRadioItem>
            );
            return option.unavailable === undefined ? (
              item
            ) : (
              <SharedTooltipTrigger
                key={option.value}
                render={item}
                label={option.unavailable}
                side="right"
                disabled={false}
              />
            );
          })}
        </MenuRadioGroup>
      </MenuPopup>
    </Menu>
  );
}
