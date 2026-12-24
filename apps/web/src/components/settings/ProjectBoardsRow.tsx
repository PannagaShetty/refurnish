import { T, useGT } from "gt-react";

import { useProjectBoards } from "../ProjectBoard";
import { Button } from "../ui/button";
import { SettingsRow } from "./settingsLayout";
import { useSearchableSetting } from "./settingsSearch";

export function ProjectBoardsRow() {
  const gt = useGT();
  const row = useSearchableSetting()("project-boards");
  const [boards, setBoards] = useProjectBoards();
  const entries = Object.entries(boards);
  const remove = (projectId: string) =>
    setBoards((current) => {
      const { [projectId]: _removed, ...rest } = current;
      return rest;
    });
  return (
    <SettingsRow
      {...row}
      description={
        entries.length === 0
          ? gt`Choose Board in the workspace panel's + menu to link a project's board.`
          : gt`Board links saved on this device. Remove one to link a different board.`
      }
    >
      {entries.length > 0 ? (
        <ul className="mt-2 flex flex-col gap-1">
          {entries.map(([projectId, board]) => (
            <li key={projectId} className="flex min-w-0 items-center gap-3 text-sm">
              <span className="shrink-0 font-medium">{board.title}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground">{board.url}</span>
              <Button size="xs" variant="outline" onClick={() => remove(projectId)}>
                <T>Remove</T>
              </Button>
            </li>
          ))}
        </ul>
      ) : null}
    </SettingsRow>
  );
}
