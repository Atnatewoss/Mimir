import { watch } from "node:fs";
import { basename, dirname } from "node:path";

/**
 * Watch a config file for changes.
 *
 * The directory is watched rather than the file itself because many editors
 * save by writing a temporary file and renaming it over the original, which
 * detaches a file watcher. Events are debounced, and the returned function
 * always releases the watcher.
 */
export function watchConfig(path: string, onChange: () => void): () => void {
  const target = basename(path);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let watcher: ReturnType<typeof watch>;
  try {
    watcher = watch(dirname(path), (_event, filename) => {
      if (filename && filename.toString() !== target) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        onChange();
      }, 120);
    });
  } catch {
    return () => {};
  }
  watcher.on("error", () => {});
  return () => {
    if (timer) clearTimeout(timer);
    watcher.close();
  };
}
