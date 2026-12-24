import { useGT } from "gt-react";

import { useRightPanelStore } from "../../rightPanelStore";
import { setThreadDetailsShared, useThreadDetailsShared } from "../../threadDetailsShared";
import { Switch } from "../ui/switch";
import { SettingResetButton, SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function ThreadDetailsSharedRow() {
  const gt = useGT();
  const row = useSearchableSetting()("thread-details-shared");
  const shared = useThreadDetailsShared();
  const setShared = (next: boolean) => {
    setThreadDetailsShared(next);
    // The store reads the shared state outside its own data, so its selectors rerun here.
    useRightPanelStore.setState({});
  };
  return (
    <SettingsRow
      {...row}
      description={gt`When on, opening or closing thread details applies to every thread.`}
      resetAction={
        shared ? (
          <SettingResetButton
            ariaLabel={gt`Reset thread details to open per thread`}
            onClick={() => setShared(false)}
          />
        ) : null
      }
      control={<Switch checked={shared} onCheckedChange={setShared} aria-label={row.title} />}
    />
  );
}
