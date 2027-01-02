import type { Bot, Context } from "grammy";
import { isOwnerAsync } from "@/lib/config";
import { setAutomation } from "@/lib/signals/automation";
import { flushOwnerLogQueue, enqueueOwnerLog } from "@/lib/owner-log";

async function sendAutomationLogs(bot: Bot): Promise<void> {
  try {
    await flushOwnerLogQueue({
      getChat: (chatId) => bot.api.getChat(chatId),
      createForumTopic: (chatId, name) => bot.api.createForumTopic(chatId, name),
      sendMessage: (chatId, text, other) => bot.api.sendMessage(chatId, text, other),
      sendRichMessage: (chatId, rich, other) => bot.api.sendRichMessage(chatId, rich, other),
      sendPhoto: async (chatId, photo, other) => {
        const { InputFile } = await import("grammy");
        return bot.api.sendPhoto(chatId, new InputFile(photo, "owner-log.png"), other);
      },
    }, 30);
  } catch {
    // The change and its log entry are committed together; the next tick retries delivery.
    await enqueueOwnerLog("errors", "Owner log delivery was delayed and will be retried.");
  }
}
import { optionalBotTransport } from "@/lib/telegram/transport";
import { CHANNEL_EXTRAS, isChannelExtra, toggleExtra } from "@/lib/signals/extras";
import { sendExtraPreview } from "@/owner-panel/extras-preview";
import { setSetting } from "@/lib/signals/settings";
import { loadOwnerPanelCopy, t } from "@/owner-panel/copy";
import { presentPanelScreen } from "@/owner-panel/present";
import {
  deniedScreen,
  errorScreen,
  renderPanelScreen,
  settingsExtrasScreen,
  signalWaitScreen,
  userViewScreen,
} from "@/owner-panel/screens";
import { loadPanelSession, savePanelSession, type PanelSession } from "@/owner-panel/session";
import {
  approveFromPanel,
  closeFromPanel,
  liveMid,
  parsePrice,
  rejectFromPanel,
  saveManualSignal,
  validateDraft,
} from "@/owner-panel/signals";
import { previewBroadcastCard, queueOwnerBroadcast, sendBroadcastBatch } from "@/owner-panel/broadcast";
import {
  setPublicationEnabled,
  setPublishMode,
  saveCopyVariantRow,
  toggleCopyVariant,
  updateMenuConfig,
  updatePlanPrice,
  updateReferralPercent,
  upsertEmojiPool,
} from "@/owner-panel/settings";
import { extendUserVip, grantUserVip, revokeUserVip, setUserBanned } from "@/owner-panel/users";

async function show(bot: Bot, ctx: Context, session: PanelSession): Promise<void> {
  if (!ctx.from) return;
  await savePanelSession(ctx.from.id, session);
  try {
    await presentPanelScreen(bot, ctx, await renderPanelScreen(session));
  } catch {
    await presentPanelScreen(bot, ctx, await errorScreen());
  }
}

async function requireOwner(ctx: Context): Promise<boolean> {
  return isOwnerAsync(ctx.from?.id);
}

export async function openOwnerPanel(bot: Bot, ctx: Context): Promise<void> {
  if (!ctx.from) return;
  if (!(await requireOwner(ctx))) {
    await presentPanelScreen(bot, ctx, await deniedScreen());
    return;
  }
  await show(bot, ctx, { screen: "home", back: "home" });
}

export async function handleOwnerPanelCallback(bot: Bot, ctx: Context, data: string): Promise<void> {
  if (!ctx.from) return;
  if (!(await requireOwner(ctx))) {
    await presentPanelScreen(bot, ctx, await deniedScreen());
    return;
  }
  const copy = await loadOwnerPanelCopy();
  let session = await loadPanelSession(ctx.from.id);

  const go = async (screen: string, back: string, patch: Partial<PanelSession> = {}) => {
    session = { ...session, ...patch, screen, back, wait: patch.wait };
    await show(bot, ctx, session);
  };

  if (data === "op:home") return go("home", "home", { wait: undefined });
  if (data === "op:auto:start" || data === "op:auto:pause") {
    return go(data.slice(3), "home");
  }
  if (data === "op:auto:start:yes" || data === "op:auto:pause:yes") {
    const start = data === "op:auto:start:yes";
    const expected = start ? "auto:start" : "auto:pause";
    // Only a button on the matching confirmation screen can change automation.
    if (session.screen !== expected) {
      await show(bot, ctx, { ...session, screen: "home", back: "home", wait: undefined });
      return;
    }
    try {
      const changed = await setAutomation(start, ctx.from.id);
      if (changed) await sendAutomationLogs(bot);
    } catch {
      await presentPanelScreen(bot, ctx, await errorScreen());
      return;
    }
    return go("home", "home");
  }
  if (data === "op:stats") return go("stats", "home");
  if (data === "op:stats:u") {
    const { signalChannels } = await import("@/owner-panel/markets");
    const { statsUsersScreen } = await import("@/owner-panel/screens");
    const channels = await signalChannels(bot, ctx.me.id);
    await savePanelSession(ctx.from.id, { ...session, screen: "stats:u", back: "stats", wait: undefined });
    await presentPanelScreen(bot, ctx, await statsUsersScreen([
      ...(channels.open ? [[`${channels.open.title} members`, channels.open.members]] : []),
      ...(channels.vip ? [[`${channels.vip.title} members`, channels.vip.members]] : []),
    ]));
    return;
  }
  if (data === "op:mk" || data.startsWith("op:mk:") || data === "op:set:bio" || data === "op:set:bio:yes") {
    const markets = await import("@/owner-panel/markets");
    const actor = ctx.from.id;
    const previous = session.screen;
    const present = async (name: string, panel: Awaited<ReturnType<typeof markets.marketsScreen>>) => {
      await savePanelSession(actor, { ...session, screen: name, back: "home", wait: undefined });
      await presentPanelScreen(bot, ctx, panel);
    };
    const channels = () => markets.signalChannels(bot, ctx.me.id);
    if (data === "op:mk:go") return present("mk:go", await markets.startConfirmScreen(await channels()));
    if (data === "op:mk:go:yes") {
      // Only the button on the confirm screen may start the channels.
      const notice = previous === "mk:go" ? await markets.startBothChannels(bot, ctx.me.id, actor) : "";
      await present("mk", await markets.marketsScreen(await channels(), notice));
      if (notice.startsWith("Started")) await sendAutomationLogs(bot);
      return;
    }
    if (data === "op:mk:vt" || data === "op:mk:vt:yes") {
      const round = await import("@/owner-panel/vip-test-round");
      let notice = "";
      if (data === "op:mk:vt:yes" && previous === "mk:vt") {
        const { botTransport } = await import("@/lib/telegram/transport");
        notice = await round.sendTestRound(bot, ctx.me.id, botTransport(bot), actor);
      }
      return present("mk:vt", await round.testRoundScreen(bot, ctx.me.id, notice));
    }
    if (data === "op:mk:l") return present("mk:l", await markets.marketListScreen());
    if (data.startsWith("op:mk:t:")) return present("mk:l", await markets.marketListScreen(await markets.toggleMarket(data.slice(8), actor)));
    if (data === "op:mk:rules") return present("mk:rules", await markets.rulesScreen());
    if (data === "op:mk:acc") return present("mk:acc", await markets.accuracyScreen());
    if (data.startsWith("op:mk:ai")) {
      const ai = await import("@/owner-panel/ai-review");
      if (data === "op:mk:ai:filter") return present("mk:ai:filter", await ai.filterConfirmScreen());
      let notice = "";
      // Only the button on the confirm screen may turn the filter on.
      if (data === "op:mk:ai:filter:yes" && previous === "mk:ai:filter") notice = await ai.setMode("filter", actor);
      if (data === "op:mk:ai:shadow") notice = await ai.setMode("shadow", actor);
      if (data === "op:mk:ai:off") notice = await ai.setMode("off", actor);
      if (data === "op:mk:ai:past") notice = await ai.runPastCheck();
      return present("mk:ai", await ai.aiReviewScreen(notice));
    }
    if (data.startsWith("op:mk:pl:")) return present("mk:pl", await markets.ledgerScreen(Number(data.slice(9))));
    if (data.startsWith("op:mk:lot:")) {
      const { LOT_CHOICES, saveCalculationLots } = await import("@/lib/signals/profit");
      const lots = Number(data.slice(10));
      const known = LOT_CHOICES.includes(lots);
      if (known) await saveCalculationLots(lots, actor);
      return present("mk:pl", await markets.ledgerScreen(0, known ? `New signals are now calculated with ${lots} lot.` : ""));
    }
    if (data === "op:mk:rr") return present("mk:rr", await markets.rewardRuleScreen());
    if (data === "op:mk:rr:tp1" || data === "op:mk:rr:tp2") {
      const target = data.slice(9);
      await setSetting("reward_check_target", target, actor);
      return present("mk:rr", await markets.rewardRuleScreen(`Reward is now checked on ${target.toUpperCase()}.`));
    }
    if (data.startsWith("op:mk:st:")) return present("mk:rr", await markets.rewardRuleScreen(await markets.toggleStrategy(data.slice(9), actor)));
    if (data === "op:set:bio") return present("set:bio", await markets.profileScreen(bot));
    if (data === "op:set:bio:yes") {
      const { applyProfile } = await import("@/lib/telegram/profile");
      const notice = await applyProfile(bot.api, actor).then(() => "Set. Telegram can take a few minutes to show it everywhere.").catch(() => "Telegram did not accept the change. Try again in a minute.");
      return present("set:bio", await markets.profileScreen(bot, notice));
    }
    return present("mk", await markets.marketsScreen(await channels()));
  }
  if (data === "op:stats:r") return go("stats:r", "stats");
  if (data === "op:stats:s") return go("stats:s", "stats");
  if (data === "op:stats:f") return go("stats:f", "stats");
  if (data === "op:sig") return go("sig", "home");
  if (data === "op:sig:new") return go("sig:new", "sig", { signal: {} });
  if (data === "op:sig:L" || data === "op:sig:S") {
    return go("sig:entry", "sig:new", { signal: { direction: data === "op:sig:L" ? "LONG" : "SHORT" } });
  }
  if (data === "op:sig:live") {
    const mid = await liveMid();
    if (mid === null) {
      await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_entry"), t(copy, "signal_need_number"), "op:sig:new"));
      session.wait = "signal_entry";
      await savePanelSession(ctx.from.id, session);
      return;
    }
    session.signal = { ...session.signal, entry: mid };
    session.wait = "signal_sl";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_sl"), t(copy, "signal_need_number"), "op:sig:new"));
    return;
  }
  if (data === "op:sig:etype") {
    session.wait = "signal_entry";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_entry"), t(copy, "signal_need_number"), "op:sig:new"));
    return;
  }
  if (data === "op:sig:pend") return go("sig:pend", "sig");
  if (data === "op:sig:open") return go("sig:open", "sig");
  if (data === "op:sig:hist") return go("sig:hist", "sig");
  if (data.startsWith("op:sig:v:")) return go(`sig:v:${data.slice(9)}`, "sig");
  if (data.startsWith("op:sig:ok:")) {
    const id = data.slice(10);
    return go(`sig:okc:${id}`, `sig:v:${id}`);
  }
  if (data.startsWith("op:sig:pub:")) {
    const result = await approveFromPanel(data.slice("op:sig:pub:".length), ctx.from.id, optionalBotTransport());
    await presentPanelScreen(bot, ctx, await signalWaitScreen("Approval", result.message, "op:sig"));
    return;
  }
  if (data.startsWith("op:sig:no:")) {
    const result = await rejectFromPanel(data.slice(9), ctx.from.id);
    await presentPanelScreen(bot, ctx, await signalWaitScreen("Reject", result.message, "op:sig"));
    return;
  }
  if (data.startsWith("op:sig:cl:")) {
    const id = data.slice(10);
    return go(`sig:clc:${id}`, `sig:v:${id}`);
  }
  if (data.startsWith("op:sig:clyes:")) {
    const result = await closeFromPanel(data.slice("op:sig:clyes:".length), ctx.from.id);
    await presentPanelScreen(bot, ctx, await signalWaitScreen("Close", result.message, "op:sig"));
    return;
  }
  if (data.startsWith("op:sig:ed:")) {
    session.wait = "signal_edit";
    session.signal = { ...session.signal, publicId: data.slice(9) };
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(
      bot,
      ctx,
      await signalWaitScreen(t(copy, "signal_edit"), "Send entry SL TP1 as three numbers, for example 2650.5 2644 2657", "op:sig"),
    );
    return;
  }
  if (data === "op:sig:save") {
    if (!validateDraft(session.signal ?? {}).ok) {
      await presentPanelScreen(bot, ctx, await signalWaitScreen("Preview", t(copy, "signal_invalid"), "op:sig:new"));
      return;
    }
    const saved = await saveManualSignal(session.signal ?? {}, ctx.from.id);
    return go(`sig:v:${saved.public_id}`, "sig", { signal: { publicId: saved.public_id } });
  }
  if (data === "op:sig:tpskip") {
    const draft = { ...session.signal };
    if (draft.tp2 === undefined) draft.tp2 = null;
    else draft.tp3 = null;
    if (draft.tp1 && (draft.tp2 === null || draft.tp3 === null || draft.tp3 !== undefined)) {
      return go("sig:preview", "sig:new", { signal: draft, wait: undefined });
    }
    session.signal = draft;
    session.wait = draft.tp2 === null ? undefined : "signal_tp3";
    await savePanelSession(ctx.from.id, session);
    if (draft.tp2 === null) return go("sig:preview", "sig:new", { signal: draft });
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_tp"), "Send TP3 or tap skip.", "op:sig:new"));
    return;
  }

  if (data === "op:bc") return go("bc", "home");
  if (data === "op:bc:new") {
    session = { ...session, screen: "bc", back: "home", wait: "broadcast_text", broadcast: {} };
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "broadcast_new"), t(copy, "broadcast_text"), "op:bc"));
    return;
  }
  if (data === "op:bc:card" || data === "op:bc:nocard") {
    return go("bc:aud", "bc", { broadcast: { ...session.broadcast, withCard: data === "op:bc:card" } });
  }
  if (data === "op:bc:all" || data === "op:bc:vip" || data === "op:bc:free") {
    const audience = data.slice(6) as "all" | "vip" | "free";
    return go("bc:prev", "bc:aud", { broadcast: { ...session.broadcast, audience } });
  }
  if (data === "op:bc:prev") return go("bc:prev", "bc:aud");
  if (data === "op:bc:cfm") return go("bc:cfm", "bc:prev");
  if (data === "op:bc:go") {
    const text = session.broadcast?.text?.trim();
    const audience = session.broadcast?.audience ?? "all";
    if (!text) {
      await presentPanelScreen(bot, ctx, await signalWaitScreen("Broadcast", t(copy, "broadcast_text"), "op:bc"));
      return;
    }
    let photo: Buffer | undefined;
    if (session.broadcast?.withCard) {
      try {
        photo = await previewBroadcastCard();
      } catch {
        photo = undefined;
      }
    }
    const queued = await queueOwnerBroadcast({ text, audience, photo });
    await sendBroadcastBatch(optionalBotTransport());
    return go(`bc:st:${queued.jobId}`, "bc", { broadcast: { ...session.broadcast, jobId: queued.jobId } });
  }
  if (data.startsWith("op:bc:st:")) return go(`bc:st:${data.slice(9)}`, "bc");

  if (data === "op:set") return go("set", "home");
  if (data === "op:set:price") return go("set:price", "set");
  if (data.startsWith("op:set:pl:")) {
    session.wait = "plan_price";
    session.planCode = data.slice(10);
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_prices"), t(copy, "settings_price_prompt"), "op:set:price"));
    return;
  }
  if (data === "op:set:ref") {
    session.wait = "referral_percent";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_referral"), t(copy, "settings_percent_prompt"), "op:set"));
    return;
  }
  if (data === "op:set:card") return go("set:card", "set");
  if (data === "op:set:menu") {
    session.wait = "menu_config";
    session.screen = "set:menu";
    await savePanelSession(ctx.from.id, session);
    await show(bot, ctx, session);
    return;
  }
  if (data === "op:set:emoji") {
    session.wait = "emoji_pool";
    return go("set:emoji", "set", { wait: "emoji_pool" });
  }
  if (data === "op:set:ea") {
    session.wait = "emoji_pool";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_emoji"), "Send key custom_emoji_id weight.", "op:set:emoji"));
    return;
  }
  if (data.startsWith("op:set:ek:")) {
    session.wait = "emoji_pool";
    session.copyKey = data.slice(10);
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_emoji"), `Send custom_emoji_id and weight for ${session.copyKey}.`, "op:set:emoji"));
    return;
  }
  if (data === "op:set:copy") return go("set:copy", "set");
  if (data === "op:set:ca") {
    session.wait = "copy_variant";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_copy"), "Send situation variant_id and the body.", "op:set:copy"));
    return;
  }
  if (data.startsWith("op:set:cs:")) return go(`set:cs:${data.slice(10)}`, "set:copy");
  if (data.startsWith("op:set:ce:")) {
    session.wait = "copy_variant";
    session.copyKey = data.slice(10);
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "settings_copy"), `Send variant_id and body for ${session.copyKey}.`, "op:set:copy"));
    return;
  }
  if (data.startsWith("op:set:ct:")) {
    const [, , , situation, variantId] = data.split(":");
    if (situation && variantId) await toggleCopyVariant(situation, variantId);
    return go(`set:cs:${situation}`, "set:copy");
  }
  if (data === "op:set:ex") return go("set:ex", "set");
  if (data.startsWith("op:set:ex:t:")) {
    const name = data.slice("op:set:ex:t:".length);
    if (!isChannelExtra(name)) return go("set:ex", "set");
    const result = await toggleExtra(name, ctx.from.id);
    const label = CHANNEL_EXTRAS[name].label;
    const notice = result.missing.length ? `${label} stays off. It needs ${result.missing.join(" and ")} first.` : `${label} is now ${result.on ? "on" : "off"}.`;
    await savePanelSession(ctx.from.id, { ...session, screen: "set:ex", back: "set", wait: undefined });
    await presentPanelScreen(bot, ctx, await settingsExtrasScreen(notice));
    return;
  }
  if (data === "op:set:ex:p:weekly" || data === "op:set:ex:p:teaser") {
    const sent = await sendExtraPreview(bot, ctx.from.id, data.endsWith("weekly") ? "weekly" : "teaser").catch(() => "The preview could not be sent. Try again.");
    await savePanelSession(ctx.from.id, { ...session, screen: "set:ex", back: "set", wait: undefined });
    await presentPanelScreen(bot, ctx, await settingsExtrasScreen(sent));
    return;
  }
  if (data === "op:set:pub") return go("set:pub", "set");
  if (data === "op:set:man") {
    await setPublishMode("manual", ctx.from.id);
    await sendAutomationLogs(bot);
    return go("set:pub", "set");
  }
  if (data === "op:set:auto") return go("set:autoc", "set:pub");
  if (data === "op:set:autoyes") {
    await setPublishMode("auto", ctx.from.id);
    await sendAutomationLogs(bot);
    return go("set:pub", "set");
  }
  if (data === "op:set:pon") return go("set:ponc", "set:pub");
  if (data === "op:set:ponyes") {
    await setPublicationEnabled(true, ctx.from.id);
    await sendAutomationLogs(bot);
    return go("set:pub", "set");
  }
  if (data === "op:set:poff") {
    await setPublicationEnabled(false, ctx.from.id);
    await sendAutomationLogs(bot);
    return go("set:pub", "set");
  }
  if (
    data === "op:vip" || data === "op:vip:rs" ||
    data === "op:set:vip" || data === "op:set:vip:rs" ||
    data === "op:usr:vip" || data === "op:usr:vip:rs" ||
    data === "op:stats:vip" || data === "op:stats:vip:rs"
  ) {
    const { settingsVipScreen } = await import("@/owner-panel/screens");
    const { resyncVipChannel } = await import("@/lib/membership/channel");
    const api = {
      getChatMember: async (chatId: number | string, userId: number) => (await bot.api.getChatMember(chatId, userId)) as unknown as Record<string, unknown>,
      getChatMemberCount: (chatId: number | string) => bot.api.getChatMemberCount(chatId),
      getChat: async (chatId: number | string) => {
        const info = await bot.api.getChat(chatId);
        return { title: "title" in info ? info.title : undefined, type: info.type };
      },
      botId: ctx.me.id,
    };
    const back = data.startsWith("op:usr") ? "op:usr" : data.startsWith("op:stats") ? "op:stats:u" : data.startsWith("op:set") ? "op:set" : "op:home";
    const resync = data.startsWith("op:usr") ? "op:usr:vip:rs" : data.startsWith("op:stats") ? "op:stats:vip:rs" : data.startsWith("op:set") ? "op:set:vip:rs" : "op:vip:rs";
    if (data.endsWith(":rs")) await resyncVipChannel(api, ctx.me.id);
    session = { ...session, screen: "set:vip", back: back === "op:home" ? "home" : back.replace(/^op:/, ""), wait: undefined };
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await settingsVipScreen(api, back, resync));
    return;
  }

  if (data === "op:log") return go("log", "home");
  if (data === "op:log:health") return go("log:health", "log");
  if (data === "op:log:audit") return go("log:audit", "log");
  if (data === "op:log:jobs") return go("log:jobs", "log");

  if (data === "op:usr") return go("usr", "home");
  if (data === "op:usr:find") {
    session.wait = "user_search";
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "users_search"), t(copy, "users_prompt"), "op:usr"));
    return;
  }
  if (data.startsWith("op:usr:v:")) return go(`usr:v:${data.slice(9)}`, "usr", { selectedUser: Number(data.slice(9)) });
  if (data.startsWith("op:usr:g:")) {
    await grantUserVip(Number(data.slice(9)), ctx.from.id);
    await presentPanelScreen(bot, ctx, await userViewScreen(Number(data.slice(9))));
    return;
  }
  if (data.startsWith("op:usr:e:")) {
    await extendUserVip(Number(data.slice(9)), ctx.from.id);
    await presentPanelScreen(bot, ctx, await userViewScreen(Number(data.slice(9))));
    return;
  }
  if (data.startsWith("op:usr:r:")) {
    const id = data.slice(9);
    return go(`usr:rc:${id}`, `usr:v:${id}`);
  }
  if (data.startsWith("op:usr:ryes:")) {
    await revokeUserVip(Number(data.slice("op:usr:ryes:".length)), ctx.from.id);
    await presentPanelScreen(bot, ctx, await userViewScreen(Number(data.slice("op:usr:ryes:".length))));
    return;
  }
  if (data.startsWith("op:usr:b:")) {
    const id = data.slice(9);
    return go(`usr:bc:${id}`, `usr:v:${id}`);
  }
  if (data.startsWith("op:usr:u:") || data.startsWith("op:usr:byes:")) {
    const id = Number(data.startsWith("op:usr:byes:") ? data.slice("op:usr:byes:".length) : data.slice("op:usr:u:".length));
    await setUserBanned(id, data.startsWith("op:usr:byes:"), ctx.from.id);
    await presentPanelScreen(bot, ctx, await userViewScreen(id));
    return;
  }

  await show(bot, ctx, { screen: session.back === "home" ? "home" : session.back, back: "home" });
}

export async function consumeOwnerPanelText(bot: Bot, ctx: Context): Promise<boolean> {
  if (!ctx.from || !ctx.message?.text || ctx.message.text.startsWith("/")) return false;
  if (!(await requireOwner(ctx))) return false;
  const session = await loadPanelSession(ctx.from.id);
  if (!session.wait) return false;
  const copy = await loadOwnerPanelCopy();
  const text = ctx.message.text.trim();

  const fail = async (message: string) => {
    await presentPanelScreen(bot, ctx, await signalWaitScreen("Owner panel", message, "op:home"));
  };

  if ((session.wait === "signal_tp2" || session.wait === "signal_tp3") && text.toLowerCase() === "skip") {
    const draft = { ...session.signal };
    if (session.wait === "signal_tp2") {
      draft.tp2 = null;
      draft.tp3 = null;
    } else {
      draft.tp3 = null;
    }
    session.signal = draft;
    session.wait = undefined;
    session.screen = "sig:preview";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "signal_entry" || session.wait === "signal_sl" || session.wait === "signal_tp1" || session.wait === "signal_tp2" || session.wait === "signal_tp3") {
    const price = parsePrice(text);
    if (price === null) {
      await fail(t(copy, "signal_need_number"));
      return true;
    }
    const draft = { ...session.signal };
    if (session.wait === "signal_entry") {
      draft.entry = price;
      session.wait = "signal_sl";
      session.signal = draft;
      await savePanelSession(ctx.from.id, session);
      await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_sl"), t(copy, "signal_need_number"), "op:sig:new"));
      return true;
    }
    if (session.wait === "signal_sl") {
      draft.stopLoss = price;
      session.wait = "signal_tp1";
      session.signal = draft;
      await savePanelSession(ctx.from.id, session);
      await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_tp"), "Send TP1.", "op:sig:new"));
      return true;
    }
    if (session.wait === "signal_tp1") {
      draft.tp1 = price;
      session.wait = "signal_tp2";
      session.signal = draft;
      await savePanelSession(ctx.from.id, session);
      await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_tp"), "Send TP2, or send skip.", "op:sig:new"));
      return true;
    }
    if (session.wait === "signal_tp2") {
      draft.tp2 = price;
      session.wait = "signal_tp3";
      session.signal = draft;
      await savePanelSession(ctx.from.id, session);
      await presentPanelScreen(bot, ctx, await signalWaitScreen(t(copy, "signal_tp"), "Send TP3, or send skip.", "op:sig:new"));
      return true;
    }
    draft.tp3 = price;
    session.signal = draft;
    session.wait = undefined;
    session.screen = "sig:preview";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "signal_edit") {
    const parts = text.split(/\s+/).map(Number);
    if (parts.length < 3 || parts.some((value) => !Number.isFinite(value))) {
      await fail(t(copy, "signal_need_number"));
      return true;
    }
    const publicId = session.signal?.publicId;
    if (!publicId) {
      await fail("No signal selected.");
      return true;
    }
    const result = await (await import("@/owner-panel/signals")).editFromPanel(publicId, ctx.from.id, {
      entry: parts[0],
      stopLoss: parts[1],
      tp1: parts[2],
      tp2: parts[3] ?? null,
      tp3: parts[4] ?? null,
    });
    session.wait = undefined;
    await savePanelSession(ctx.from.id, session);
    await presentPanelScreen(bot, ctx, await signalWaitScreen("Edit", result.message, `op:sig:v:${publicId}`));
    return true;
  }

  if (session.wait === "broadcast_text") {
    session.broadcast = { ...session.broadcast, text };
    session.wait = undefined;
    session.screen = "bc:card";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "user_search") {
    session.userQuery = text.replace(/^@/, "");
    session.wait = undefined;
    session.screen = "usr:res";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "plan_price") {
    const stars = Number(text);
    if (!session.planCode || !Number.isInteger(stars) || stars <= 0) {
      await fail(t(copy, "settings_price_prompt"));
      return true;
    }
    await updatePlanPrice(session.planCode, stars, ctx.from.id);
    session.wait = undefined;
    session.screen = "set:price";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "referral_percent") {
    const percent = Number(text);
    if (!Number.isFinite(percent) || percent < 0) {
      await fail(t(copy, "settings_percent_prompt"));
      return true;
    }
    await updateReferralPercent(percent, ctx.from.id);
    session.wait = undefined;
    session.screen = "set";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "menu_config") {
    try {
      await updateMenuConfig(text, ctx.from.id);
    } catch {
      await fail(t(copy, "settings_json_prompt"));
      return true;
    }
    session.wait = undefined;
    session.screen = "set:menu";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "emoji_pool") {
    const parts = text.split(/\s+/);
    const key = session.copyKey && parts.length < 3 ? session.copyKey : parts[0];
    const customEmojiId = session.copyKey && parts.length < 3 ? parts[0] : parts[1];
    const weight = Number(session.copyKey && parts.length < 3 ? parts[1] ?? "1" : parts[2] ?? "1");
    try {
      if (!key || !customEmojiId) throw new Error("missing");
      await upsertEmojiPool(key, customEmojiId, Number.isFinite(weight) ? weight : 1);
    } catch {
      await fail("Send key custom_emoji_id weight. The id must already be in emoji_library.");
      return true;
    }
    session.wait = undefined;
    session.copyKey = undefined;
    session.screen = "set:emoji";
    await show(bot, ctx, session);
    return true;
  }

  if (session.wait === "copy_variant") {
    const parts = text.split(/\s+/);
    const situation = session.copyKey ?? parts[0];
    const variantId = session.copyKey ? parts[0] : parts[1];
    const body = session.copyKey ? parts.slice(1).join(" ") : parts.slice(2).join(" ");
    try {
      if (!situation || !variantId || !body) throw new Error("missing");
      await saveCopyVariantRow(situation, variantId, body);
    } catch {
      await fail("Send situation variant_id and the body.");
      return true;
    }
    session.wait = undefined;
    session.screen = `set:cs:${situation}`;
    await show(bot, ctx, session);
    return true;
  }

  return false;
}

export function registerOwnerPanel(bot: Bot): void {
  bot.command("panel", async (ctx) => {
    await openOwnerPanel(bot, ctx);
  });

  bot.on("callback_query:data", async (ctx, next) => {
    const data = ctx.callbackQuery.data;
    if (!data.startsWith("op:")) return next();
    await ctx.answerCallbackQuery();
    await handleOwnerPanelCallback(bot, ctx, data);
  });
}
