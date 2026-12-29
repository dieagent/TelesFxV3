import { sql, sqlOne } from "@/lib/db";
import { isOwnerAsync } from "@/lib/config";
import { marketSpec } from "@/lib/market/instruments";
import { loadQuote } from "@/lib/market/service";
import { freshPrice, loadMarketStates } from "@/lib/market/state";
import { loadMarketSnapshotView } from "@/lib/market/views";
import { loadSignalByPublicId, loadTargets } from "@/lib/signals/store";
import {
  computeLiveProgress,
  liveProgressCopyValues,
  liveProgressFallbackHtml,
  type LiveProgress,
} from "@/lib/signals/live-progress";

type NavPrefs = {
  signalPublicId?: string;
  [key: string]: unknown;
};

type DetailChatRow = {
  chat_id: string;
  last_bot_message_id: string;
  prefs: unknown;
};

type TelegramUserRow = {
  id: string;
  locale: string;
  first_name: string | null;
  telegram_user_id: string;
};

function asPrefs(raw: unknown): NavPrefs {
  if (!raw) return {};
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === "object" ? (parsed as NavPrefs) : {};
    } catch {
      return {};
    }
  }
  if (typeof raw === "object") return raw as NavPrefs;
  return {};
}

function publicIdFromPrefs(prefs: NavPrefs): string | null {
  const value = prefs.signalPublicId;
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

/** Live price of the signal's own market; gold uses the desk quote. */
export async function latestMid(symbol = "XAUUSD"): Promise<number | null> {
  if (symbol !== "XAUUSD") return freshPrice(await loadMarketStates(), symbol);
  try {
    const loaded = await loadQuote();
    if (Number.isFinite(loaded.quote.mid)) return loaded.quote.mid;
  } catch {
    // Fall through to the snapshot view.
  }
  try {
    const snapshot = await loadMarketSnapshotView();
    if (Number.isFinite(snapshot.raw.mid)) return snapshot.raw.mid;
  } catch {
    return null;
  }
  return null;
}

export async function rememberSignalScreen(chatId: number, publicId: string): Promise<void> {
  const id = publicId.trim();
  if (!Number.isFinite(chatId) || !id) return;
  await sql(
    `insert into chat_nav_state (chat_id, prefs, updated_at) values ($1, $2::jsonb, now())
     on conflict (chat_id) do update set prefs = chat_nav_state.prefs || excluded.prefs, updated_at = now()`,
    [chatId, JSON.stringify({ signalPublicId: id })],
  ).catch(() => undefined);
}

export async function listSignalDetailChats(): Promise<Array<{ chatId: number; messageId: number; publicId: string }>> {
  const rows = await sql<DetailChatRow>(
    `select chat_id::text as chat_id, last_bot_message_id::text as last_bot_message_id, prefs
     from chat_nav_state
     where last_screen = 'signals.detail' and last_bot_message_id is not null`,
  ).catch(() => []);
  const chats: Array<{ chatId: number; messageId: number; publicId: string }> = [];
  for (const row of rows) {
    const chatId = Number(row.chat_id);
    const messageId = Number(row.last_bot_message_id);
    const publicId = publicIdFromPrefs(asPrefs(row.prefs));
    if (!Number.isFinite(chatId) || !Number.isFinite(messageId) || !publicId) continue;
    chats.push({ chatId, messageId, publicId });
  }
  return chats;
}

export async function loadLiveProgressForSignal(publicId: string): Promise<LiveProgress | null> {
  const signal = await loadSignalByPublicId(publicId).catch(() => null);
  if (!signal) return null;
  const targets = await loadTargets(signal.id).catch(() => []);
  const tp1 = targets.find((target) => target.index === 1)?.price;
  if (!Number.isFinite(tp1)) return null;
  const price = await latestMid(signal.symbol);
  if (price === null) return null;
  const tp2 = targets.find((target) => target.index === 2)?.price ?? null;
  const tp3 = targets.find((target) => target.index === 3)?.price ?? null;
  return computeLiveProgress({
    direction: signal.direction === "SHORT" ? "SHORT" : "LONG",
    entry: Number(signal.entry),
    stop: Number(signal.stop_loss),
    tp1: Number(tp1),
    tp2,
    tp3,
    price,
    status: signal.status,
    pipSize: marketSpec(signal.symbol).pip,
    digits: marketSpec(signal.symbol).digits,
  });
}

async function loadChatUser(chatId: number): Promise<TelegramUserRow | null> {
  return sqlOne<TelegramUserRow>(
    `select u.id::text as id, u.locale, a.first_name, a.telegram_user_id::text as telegram_user_id
     from telegram_accounts a
     join users u on u.id = a.user_id
     where a.telegram_user_id = $1`,
    [chatId],
  ).catch(() => null);
}

export async function refreshOpenSignalScreens(bot: import("grammy").Bot): Promise<number> {
  let edits = 0;
  try {
    const chats = await listSignalDetailChats();
    if (!chats.length) return 0;
    const [{ buildScreen }, { editRichDesk }, { situationForScreen }] = await Promise.all([
      import("@/lib/nav/screens"),
      import("@/copy/sendRich"),
      import("@/copy/situations"),
    ]);
    for (const chat of chats) {
      try {
        const user = await loadChatUser(chat.chatId);
        if (!user) continue;
        const telegramUserId = Number(user.telegram_user_id);
        const screen = await buildScreen("signals.detail", {
          userId: user.id,
          telegramUserId: Number.isFinite(telegramUserId) ? telegramUserId : chat.chatId,
          firstName: user.first_name?.trim() || "trader",
          locale: user.locale || "en",
          owner: await isOwnerAsync(chat.chatId),
          signalId: chat.publicId,
        });
        // A locked signal must not get its levels back through the live progress block.
        const locked = screen.situation === "signals.detail_locked";
        const progress = locked ? null : await loadLiveProgressForSignal(chat.publicId);
        const values = {
          ...(screen.values ?? {}),
          ...(progress ? liveProgressCopyValues(progress) : {}),
        };
        const edited = await editRichDesk(bot, chat.chatId, chat.messageId, {
          situation: screen.situation ?? situationForScreen(screen.id),
          values,
          lists: screen.lists,
          buttons: screen.buttons,
          photo: screen.photo,
          fallbackHtml: progress ? `${screen.html}${liveProgressFallbackHtml(progress)}` : screen.html,
          appendHtml: screen.appendHtml,
        });
        if (edited) edits += 1;
      } catch {
        // Skip a chat that cannot be rebuilt; the tick must keep going.
      }
    }
  } catch {
    return edits;
  }
  return edits;
}
