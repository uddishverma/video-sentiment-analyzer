import { z } from "zod";
export const channel = z.object({
  label: z.string().max(100),
  score: z.number().min(0).max(1),
  detail: z.string().max(5000),
});
export const resultSchema = z.object({
  source: z.enum(["demo", "transformers", "sagemaker"]),
  text: channel.nullable(),
  audio: channel.nullable(),
  visual: channel.nullable(),
  transcript: z.string().max(100000),
  durationSeconds: z.number().nonnegative().optional(),
});
export type Result = z.infer<typeof resultSchema>;
export function demoAnalysis(transcript: string): Result {
  const words = transcript.toLowerCase().match(/[a-z]+/g) || [];
  const positive = new Set([
    "good",
    "great",
    "love",
    "excellent",
    "happy",
    "amazing",
    "enjoy",
    "wonderful",
    "best",
  ]);
  const negative = new Set([
    "bad",
    "hate",
    "awful",
    "terrible",
    "sad",
    "worst",
    "poor",
    "disappointing",
    "angry",
  ]);
  const p = words.filter((x) => positive.has(x)).length,
    n = words.filter((x) => negative.has(x)).length;
  return {
    source: "demo",
    transcript,
    text: transcript.trim()
      ? {
          label: p === n ? "neutral" : p > n ? "positive" : "negative",
          score: p + n ? Math.max(p, n) / (p + n) : 0,
          detail: `Lexicon demo: ${p} positive and ${n} negative keyword matches. Score is keyword agreement, not calibrated confidence. Negation and sarcasm are not modeled.`,
        }
      : null,
    audio: null,
    visual: null,
  };
}
