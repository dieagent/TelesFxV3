import { InlineKeyboard } from "grammy";
import { escapeHtml } from "@/lib/bot/format";
import { activeProviders, keyPresence } from "@/lib/ai/review/providers";
import { loadReviewMode, saveReviewMode, type ReviewMode } from "@/lib/ai/review/review";
import { reviewPastSignals, reviewResults, type GroupScore } from "@/lib/ai/review/results";
import { loadOwnerPanelCopy } from "@/owner-panel/copy";
import type { PanelScreen } from "@/owner-panel/present";
import { screen, table, withNav } from "@/owner-panel/screens";

const MODE_NAME: Record<ReviewMode, string> = { off: "Off", shadow: "Watch only", filter: "Filter" };
const FEW = 30;

const avg = (score: GroupScore) => (score.averageR === null ? "-" : `${score.averageR > 0 ? "+" : ""}${score.averageR}R`);
const row = (name: string, score: GroupScore) => [name, String(score.signals), `${score.wins} / ${score.losses}`, avg(score)];
const note = (text: string) => (text ? `<blockquote>${escapeHtml(text)}</blockquote>` : "");

export async function aiReviewScreen(notice = ""): Promise<PanelScreen> {
  const copy = await loadOwnerPanelCopy();
  const [mode, results] = [await loadReviewMode(), await reviewResults()];
  const models = activeProviders();
  const keys = keyPresence();
  const live = results.live;
  const decided = live.take.wins + live.take.losses + live.skip.wins + live.skip.losses;
  const keyboard = new InlineKeyboard();
  if (mode !== "shadow") keyboard.text("Watch only", "op:ai:rv:shadow");
  if (mode !== "filter") keyboard.text("Use as filter", "op:ai:rv:filter");
  if (mode !== "off") keyboard.text("Turn off", "op:ai:rv:off");
  keyboard.row();
  if (models.length) keyboard.text("Check past signals", "op:ai:rv:past").row();
  return screen([
    "<h3>{e:analysis} AI signal check</h3>",
    note(notice),
    "<p>The AI only looks at signals the rules already made. It never makes a signal and never changes entry, stop or targets.</p>",
    table(["Setting", "Now"], [
      ["Mode", MODE_NAME[mode]],
      ["Models in use", models.length ? models.map((model) => `${model.label}: ${model.model}`).join(", ") : "none, add a key in Vercel"],
    ]),
    `<details><summary>Keys (names only)</summary>${table(["Provider", "Vercel name", "Key set", "Model"], keys.map((key) => [key.label, key.keyEnv, key.set ? "yes" : "no", key.model]))}</details>`,
    table(["Live signals", "Closed", "W / L", "Average"], [row("AI said take", live.take), row("AI said skip", live.skip), row("AI gave no answer", live.none)]),
    `<p>Held back by the filter: ${live.heldBack}. ${decided < FEW ? `Only ${decided} closed so far: wait for at least ${FEW} before trusting the split.` : "AI take should beat AI skip clearly before the filter is trusted."}</p>`,
    results.replay.reviewed
      ? table(["Past check", "Signals", "W / L", "Average"], [row("AI said take", results.replay.take), row("AI said skip", results.replay.skip)])
      : "",
    "<details><summary>How it works</summary><p>Watch only: every signal still goes out as the rules say, and the AI's answer is kept, so this screen can show later whether signals the AI liked did better. Filter: a signal most models want to skip is held back. Nobody has proven yet that the AI helps, so the filter stays off until the live split shows it. Past check: the AI sees closed signals as if they were new, without the date, the result or the news of that time. It is only a first look: results are counted the same way as the Accuracy screen.</p></details>",
  ].join(""), withNav(keyboard, copy, "op:mk"));
}

export function filterConfirmScreen(copyBack = "op:ai:rv"): Promise<PanelScreen> {
  return loadOwnerPanelCopy().then((copy) => screen([
    "<h3>{e:analysis} Use the AI as a filter?</h3>",
    "<p>Signals that most AI models want to skip will not be posted in either channel. Nobody has proven yet that the AI picks better than the rules, so this can also hold back good signals. You can switch back to Watch only any time.</p>",
  ].join(""), withNav(new InlineKeyboard().text("Yes, use as filter", "op:ai:rv:filter:yes").danger().text("Cancel", copyBack), copy, copyBack)));
}

export async function setMode(mode: ReviewMode, actor: number): Promise<string> {
  await saveReviewMode(mode, actor);
  return `AI signal check is now: ${MODE_NAME[mode]}.`;
}

export async function runPastCheck(): Promise<string> {
  const result = await reviewPastSignals(12);
  if (!result.done) return "No closed signal is left to check, or no key is set.";
  return `Checked ${result.done} past signals${result.errors ? `, ${result.errors} got no answer` : ""}. ${result.left ? `${result.left} left: tap again.` : "All done."}`;
}
