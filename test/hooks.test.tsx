import { expect, test } from "bun:test";
import { testRender } from "@opentui/react/test-utils";
import { setKeyboardOwned, useModuleKeyboard } from "../src/app/modules/hooks";

function Probe({ onKey }: { onKey: (name: string) => void }) {
  useModuleKeyboard(true, (key) => onKey(key.name));
  return <text>probe</text>;
}

test("module keyboards stand down while an overlay owns the keyboard", async () => {
  const seen: string[] = [];
  setKeyboardOwned(true);
  const setup = await testRender(<Probe onKey={(name) => seen.push(name)} />, { width: 20, height: 3 });
  try {
    await setup.flush();
    setup.mockInput.pressKey("a");
    await setup.flush();
    expect(seen).toEqual([]);

    setKeyboardOwned(false);
    setup.mockInput.pressKey("b");
    await setup.flush();
    expect(seen).toEqual(["b"]);
  } finally {
    setKeyboardOwned(false);
    await setup.dispose();
  }
});
