import { expect, test } from "bun:test";
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { TerminalSession } from "../src/modules/terminal/TerminalSession";

test.skipIf(!existsSync("/bin/sh"))(
  "a direct integration PTY inherits HOME and a terminal TERM",
  async () => {
    const session = new TerminalSession({
      id: "terminal-env-test",
      shell: "/bin/sh",
      args: ["-c", "printf '%s\\n%s\\n' \"$TERM\" \"$HOME\""],
      cwd: homedir(),
      cols: 40,
      rows: 8,
    });

    try {
      const output = await new Promise<string>((resolve, reject) => {
        let text = "";
        let stop = () => {};
        const timer = setTimeout(() => reject(new Error(`timed out: ${JSON.stringify(text)}`)), 2_000);
        stop = session.onData((data) => {
          text += new TextDecoder().decode(data);
          if (text.includes("xterm-256color") && text.includes(homedir())) {
            clearTimeout(timer);
            stop();
            resolve(text);
          }
        });
      });

      expect(output).toContain("xterm-256color");
      expect(output).toContain(homedir());
    } finally {
      session.dispose();
    }
  },
);
