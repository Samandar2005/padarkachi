import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";

/**
 * Asks questions in a terminal. For `askHidden` nothing that is typed is shown,
 * not even its length.
 */
export function createPrompt(
  input: NodeJS.ReadableStream,
  output: NodeJS.WritableStream,
) {
  let hidden = false;
  const echo = new Writable({
    write(chunk, _encoding, done) {
      if (!hidden) output.write(chunk);
      done();
    },
  });
  const lines = createInterface({
    input,
    output: echo,
    terminal: true,
    // Otherwise the up arrow would bring a typed password back, visibly.
    historySize: 0,
  });

  return {
    ask: (question: string) => lines.question(question),
    async askHidden(question: string): Promise<string> {
      output.write(question);
      hidden = true;
      try {
        return await lines.question("");
      } finally {
        hidden = false;
        output.write("\n");
      }
    },
    close: () => lines.close(),
  };
}
