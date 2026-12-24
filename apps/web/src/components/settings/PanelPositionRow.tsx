import { useGT } from "gt-react";

import { PANEL_POSITIONS, type PanelPosition, usePanelPosition } from "../../bottomDock";
import { Select, SelectItem, SelectPopup, SelectTrigger, SelectValue } from "../ui/select";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function PanelPositionRow() {
  const gt = useGT();
  const searchableSetting = useSearchableSetting();
  const [position, setPosition] = usePanelPosition();
  const labels: Record<PanelPosition, string> = {
    auto: gt`Auto (default)`,
    side: gt`Beside the chat`,
    bottom: gt`Below the chat`,
  };
  return (
    <SettingsRow
      {...searchableSetting("panel-position")}
      description={gt`Choose where the workspace panel with the browser, files and diffs opens. Auto puts it below the chat while the window is taller than it is wide.`}
      resetAction={
        position === "auto" ? null : (
          <SettingResetButton
            ariaLabel={gt`Reset panel position to default`}
            onClick={() => setPosition("auto")}
          />
        )
      }
      control={
        <div className="w-full sm:w-45">
          <Select
            value={position}
            onValueChange={(value) => {
              const next = PANEL_POSITIONS.find((candidate) => candidate === value);
              if (next) setPosition(next);
            }}
          >
            <SelectTrigger size="sm" className="w-full min-w-0" aria-label={gt`Panel position`}>
              <SelectValue>{labels[position]}</SelectValue>
            </SelectTrigger>
            <SelectPopup align="end" alignItemWithTrigger={false}>
              {PANEL_POSITIONS.map((value) => (
                <SelectItem key={value} value={value}>
                  {labels[value]}
                </SelectItem>
              ))}
            </SelectPopup>
          </Select>
        </div>
      }
    />
  );
}
