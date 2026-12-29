import type { Bot } from "grammy";
import { enqueueOwnerLog } from "@/lib/owner-log";
import { refreshOwnerIds } from "@/lib/owner-ids";

/** Shown on the bot's profile page and in shared links. Telegram allows 120 characters. */
export const BOT_BIO = "Gold, crypto, index and forex signals with entry, stop loss, targets and recorded results. Trading involves risk.";

/** Shown in the empty chat, before someone taps Start. Telegram allows 512 characters. */
export const BOT_DESCRIPTION = [
  "Teles Fx V3 is your trading desk in one chat.",
  "",
  "• Signals with entry, stop loss and targets",
  "• Every result recorded, wins and losses",
  "• Live gold price, charts and price alerts",
  "• Economic calendar and market news",
  "• VIP: signals for 15 markets, including gold, Bitcoin, Nasdaq, oil and forex",
  "",
  "Tap Start to open the desk.",
  "",
  "Research signals only, not financial advice. Trading involves risk.",
].join("\n");

export const BOT_COMMANDS = [
  { command: "start", description: "Open the desk" },
  { command: "menu", description: "Main menu" },
  { command: "price", description: "Live gold price" },
  { command: "alert", description: "Set a price alert" },
  { command: "notifications", description: "Choose your notifications" },
  { command: "paysupport", description: "Payment help" },
  { command: "terms", description: "Terms" },
];
const OWNER_COMMANDS = [{ command: "panel", description: "Owner panel" }, ...BOT_COMMANDS];

export type ProfileApi = Pick<Bot["api"], "getMyDescription" | "getMyShortDescription" | "setMyDescription" | "setMyShortDescription" | "setMyCommands" | "setChatMenuButton">;

export async function currentProfile(api: ProfileApi): Promise<{ bio: string; description: string }> {
  const [bio, description] = await Promise.all([
    api.getMyShortDescription().then((row) => row.short_description).catch(() => ""),
    api.getMyDescription().then((row) => row.description).catch(() => ""),
  ]);
  return { bio, description };
}

/** The old texts go to the owner log first, so they can be put back. The name and picture stay. */
export async function applyProfile(api: ProfileApi, actor: number): Promise<void> {
  const before = await currentProfile(api);
  await enqueueOwnerLog("admin", `Bot profile text changed by ${actor}. Old bio: ${before.bio || "empty"}. Old description: ${before.description || "empty"}`);
  await api.setMyShortDescription(BOT_BIO);
  await api.setMyDescription(BOT_DESCRIPTION);
  await api.setMyCommands(BOT_COMMANDS);
  for (const owner of await refreshOwnerIds()) {
    await api.setMyCommands(OWNER_COMMANDS, { scope: { type: "chat", chat_id: owner } }).catch(() => undefined);
  }
  await api.setChatMenuButton({ menu_button: { type: "commands" } });
}
