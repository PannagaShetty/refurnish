import { describe, expect, it } from "vite-plus/test";

import { resolveComposerControlsOwnership } from "./composerControlsOwnership";

const base = {
  permissionsShownInStrip: true,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  it("keeps permissions accessible exactly once with and without the context strip", () => {
    const result = resolveComposerControlsOwnership({ ...base, permissionsShownInStrip: false });
    expect(result).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
      overflowShowsPermissions: false,
    });
    expect(resolveComposerControlsOwnership(base)).toMatchObject({
      showModeBlock: false,
      overflowShowsPermissions: false,
    });
    expect(
      resolveComposerControlsOwnership({
        ...base,
        permissionsShownInStrip: false,
        measuredHiddenBlockCount: 1,
      }).overflowShowsPermissions,
    ).toBe(true);
  });
});
