import type { IconName } from "@editor/ui/Icon";

/** The app saves files to disk, so the action that writes a file wears the Save icon. */
export function useFileActionIcons(): {
  upload: IconName;
  download: IconName;
} {
  return {
    upload: "upload",
    download: "save",
  };
}
