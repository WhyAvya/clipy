import { fork, type ChildProcess } from "node:child_process";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";
import { transcribeLocal } from "../src/local.js";

vi.mock("node:child_process", () => ({ fork: vi.fn() }));
vi.mock("../src/models.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/models.js")>()),
  modelStatus: () => ({ installed: true, dir: "/unused" }),
}));

it.each([
  {
    name: "reports a silent chunk when speech is only in its overlap",
    durationSec: 360,
    silence: { startSec: 129, endSec: 270 },
    failedIndex: -1,
    gap: { startMs: 130_000, endMs: 199_500, reason: "no speech detected" },
  },
  {
    name: "reports the full chunk when transcription fails after trimming",
    durationSec: 300,
    silence: { startSec: 120, endSec: 240 },
    failedIndex: 1,
    gap: { startMs: 130_000, endMs: 300_000, reason: "the local model could not transcribe this part" },
  },
])("$name", async ({ durationSec, silence, failedIndex, gap }) => {
  const child = Object.assign(new EventEmitter(), {
    send({ pieces }: { pieces: { index: number }[] }) {
      queueMicrotask(() => {
        for (const { index } of pieces) {
          if (index === failedIndex) child.emit("message", { type: "error", index });
          else child.emit("message", { type: "result", index, text: "speech", tokens: [], timestamps: [] });
        }
        child.emit("exit");
      });
    },
  });
  vi.mocked(fork).mockReturnValueOnce(child as unknown as ChildProcess);

  const result = await transcribeLocal(
    {
      wavPath: "unused.wav",
      info: { durationSec, sampleRate: 16_000, channels: 1, bitsPerSample: 16, dataOffset: 44, dataBytes: durationSec * 32_000 },
      silences: async () => [silence],
      noSpeech: async () => [silence],
    },
    "english-fast",
    undefined,
    fileURLToPath(import.meta.url),
  );

  expect(result.gaps).toEqual([gap]);
});
