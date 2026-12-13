import { expect, it } from "vitest";
import { joinedLessonWav, lessonPcm } from "@/lib/audio/lesson-wav";

it("combines valid lesson audio in order behind one WAV header", async () => {
  const left = new Uint8Array(new Int16Array([700, 800, 900]).buffer);
  const right = new Uint8Array(new Int16Array([-700, -800]).buffer);
  const blob = joinedLessonWav([left, right]);
  const wave = await blob.arrayBuffer();
  const samples = new Int16Array(lessonPcm(wave).slice().buffer);
  expect(blob.type).toBe("audio/wav");
  expect(new DataView(wave).getUint32(40, true)).toBe(wave.byteLength - 44);
  expect([...samples.subarray(0, 3)]).toEqual([700, 800, 900]);
  expect(samples.subarray(3, -2).every((value) => value === 0)).toBe(true);
  expect([...samples.subarray(-2)]).toEqual([-700, -800]);
  expect(() => lessonPcm(wave.slice(0, -2))).toThrow();
});
