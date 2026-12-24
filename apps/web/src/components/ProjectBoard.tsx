import type { ScopedThreadRef } from "@t3tools/contracts";
import * as Schema from "effect/Schema";
import { T, useGT } from "gt-react";
import { useState } from "react";
import { create } from "zustand";

import { openUrlInPreview } from "../browser/openFileInPreview";
import { useLocalStorage } from "../hooks/useLocalStorage";
import { randomUUID } from "../lib/utils";
import { previewEnvironment } from "../state/preview";
import { useAtomCommand } from "../state/use-atom-command";
import { DialogWindow } from "./DialogWindow";
import { Button } from "./ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "./ui/dialog";
import { Input } from "./ui/input";

// A project's board, such as a GitHub Projects board, opens in a browser tab of the workspace
// panel. The link is saved per project on this device the first time it is opened.

const PROJECT_BOARDS_STORAGE_KEY = "refurnish:project-boards";
const ProjectBoardsSchema = Schema.Record(
  Schema.String,
  Schema.Struct({ url: Schema.String, title: Schema.String }),
);
export type ProjectBoards = typeof ProjectBoardsSchema.Type;
const NO_BOARDS: ProjectBoards = {};

export function useProjectBoards() {
  return useLocalStorage(PROJECT_BOARDS_STORAGE_KEY, NO_BOARDS, ProjectBoardsSchema);
}

function parseBoardUrl(value: string): string | null {
  try {
    const url = new URL(value.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : null;
  } catch {
    return null;
  }
}

interface BoardProject {
  readonly id: string;
  readonly title: string;
}

interface BoardRequest {
  readonly key: string;
  readonly threadRef: ScopedThreadRef;
  readonly project: BoardProject;
}

const useBoardRequest = create<{ request: BoardRequest | null }>(() => ({ request: null }));

function useOpenBoard() {
  const openPreview = useAtomCommand(previewEnvironment.open, { reportFailure: false });
  return (threadRef: ScopedThreadRef, url: string) => {
    void openUrlInPreview({ threadRef, url, openPreview });
  };
}

/** The panel's "Board" action for the active project, or undefined where a board cannot open. */
export function useProjectBoardAction(input: {
  readonly threadRef: ScopedThreadRef | null;
  readonly project: BoardProject | null;
  readonly browserAvailable: boolean;
}): (() => void) | undefined {
  const [boards] = useProjectBoards();
  const openBoard = useOpenBoard();
  const { threadRef, project } = input;
  if (!threadRef || !project || !input.browserAvailable) return undefined;
  return () => {
    const saved = boards[project.id];
    if (saved) {
      openBoard(threadRef, saved.url);
      return;
    }
    useBoardRequest.setState({ request: { key: randomUUID(), threadRef, project } });
  };
}

export function ProjectBoardDialogHost() {
  const request = useBoardRequest((state) => state.request);
  if (!request) return null;
  const close = () => {
    if (useBoardRequest.getState().request === request) useBoardRequest.setState({ request: null });
  };
  return (
    <DialogWindow key={request.key} onWindowClosed={close}>
      <ProjectBoardDialog request={request} close={close} />
    </DialogWindow>
  );
}

function ProjectBoardDialog({ request, close }: { request: BoardRequest; close: () => void }) {
  const gt = useGT();
  const [, setBoards] = useProjectBoards();
  const openBoard = useOpenBoard();
  const [value, setValue] = useState("");
  const url = parseBoardUrl(value);
  const submit = () => {
    if (!url) return;
    setBoards((boards) => ({
      ...boards,
      [request.project.id]: { url, title: request.project.title },
    }));
    openBoard(request.threadRef, url);
    close();
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogPopup className="sm:max-w-md">
        <form
          className="flex min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <DialogHeader>
            <DialogTitle>{gt`Board for ${{ project: request.project.title }}`}</DialogTitle>
            <DialogDescription>
              <T>
                Paste the link to this project's board, such as a GitHub Projects board. It opens in
                the workspace panel's browser, where you sign in to GitHub once.
              </T>
            </DialogDescription>
          </DialogHeader>
          <DialogPanel>
            <Input
              aria-label={gt`Board link`}
              autoFocus
              type="url"
              placeholder="https://github.com/users/you/projects/1"
              value={value}
              onChange={(event) => setValue(event.target.value)}
            />
          </DialogPanel>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={close}>
              <T>Cancel</T>
            </Button>
            <Button type="submit" disabled={!url}>
              <T>Open board</T>
            </Button>
          </DialogFooter>
        </form>
      </DialogPopup>
    </Dialog>
  );
}
