export type TelegramApi = {
  sendInvoice: (args: {
    chatId: number;
    title: string;
    description: string;
    payload: string;
    currency: string;
    prices: Array<{ label: string; amount: number }>;
    startParameter?: string;
  }) => Promise<{ message_id: number }>;
  createInvoiceLink: (args: {
    title: string;
    description: string;
    payload: string;
    currency: string;
    prices: Array<{ label: string; amount: number }>;
    subscriptionPeriod?: number;
  }) => Promise<string>;
  answerPreCheckoutQuery: (id: string, ok: boolean, errorMessage?: string) => Promise<unknown>;
  refundStarPayment: (userId: number, chargeId: string) => Promise<unknown>;
  editUserStarSubscription: (userId: number, chargeId: string, isCanceled: boolean) => Promise<unknown>;
  createChatInviteLink: (args: {
    chatId: number | string;
    name?: string;
    expireDate?: number;
    memberLimit?: number;
    createsJoinRequest?: boolean;
  }) => Promise<{ invite_link: string }>;
  createChatSubscriptionInviteLink: (args: {
    chatId: number | string;
    name?: string;
    subscriptionPeriod: number;
    subscriptionPrice: number;
  }) => Promise<{ invite_link: string }>;
  approveChatJoinRequest: (chatId: number | string, userId: number) => Promise<unknown>;
  declineChatJoinRequest: (chatId: number | string, userId: number) => Promise<unknown>;
  banChatMember: (chatId: number | string, userId: number) => Promise<unknown>;
  unbanChatMember: (chatId: number | string, userId: number, onlyIfBanned?: boolean) => Promise<unknown>;
  sendMessage: (chatId: number | string, text: string) => Promise<unknown>;
  sendRichMessage?: (chatId: number | string, rich: { html?: string; blocks?: unknown[] }, extra?: Record<string, unknown>) => Promise<unknown>;
  getChatMember?: (chatId: number | string, userId: number) => Promise<Record<string, unknown>>;
  getChatMemberCount?: (chatId: number | string) => Promise<number>;
  getChat?: (chatId: number | string) => Promise<{ title?: string; type?: string }>;
  getMe?: () => Promise<{ id: number }>;
};

type GrammyApi = {
  sendInvoice: (
    chatId: number | string,
    title: string,
    description: string,
    payload: string,
    currency: string,
    prices: Array<{ label: string; amount: number }>,
    other?: Record<string, unknown>,
  ) => Promise<{ message_id: number }>;
  createInvoiceLink: (
    title: string,
    description: string,
    payload: string,
    providerToken: string,
    currency: string,
    prices: Array<{ label: string; amount: number }>,
    other?: Record<string, unknown>,
  ) => Promise<string>;
  answerPreCheckoutQuery: (id: string, ok: boolean, other?: { error_message?: string }) => Promise<unknown>;
  refundStarPayment: (userId: number, chargeId: string) => Promise<unknown>;
  editUserStarSubscription: (userId: number, chargeId: string, isCanceled: boolean) => Promise<unknown>;
  createChatInviteLink: (chatId: number | string, other?: Record<string, unknown>) => Promise<{ invite_link: string }>;
  createChatSubscriptionInviteLink: (
    chatId: number | string,
    subscriptionPeriod: number,
    subscriptionPrice: number,
    other?: Record<string, unknown>,
  ) => Promise<{ invite_link: string }>;
  approveChatJoinRequest: (chatId: number | string, userId: number) => Promise<unknown>;
  declineChatJoinRequest: (chatId: number | string, userId: number) => Promise<unknown>;
  banChatMember: (chatId: number | string, userId: number) => Promise<unknown>;
  unbanChatMember: (chatId: number | string, userId: number, other?: { only_if_banned?: boolean }) => Promise<unknown>;
  sendMessage: (chatId: number | string, text: string, other?: Record<string, unknown>) => Promise<unknown>;
  sendRichMessage?: (...args: never[]) => Promise<unknown>;
  getChatMember?: (...args: never[]) => Promise<unknown>;
  getChatMemberCount?: (...args: never[]) => Promise<unknown>;
  getChat?: (...args: never[]) => Promise<unknown>;
  getMe?: (...args: never[]) => Promise<unknown>;
};

export function grammyTelegram(api: GrammyApi): TelegramApi {
  return {
    sendInvoice: (args) =>
      api.sendInvoice(args.chatId, args.title, args.description, args.payload, args.currency, args.prices, {
        provider_token: "",
        start_parameter: args.startParameter,
      }),
    createInvoiceLink: (args) =>
      api.createInvoiceLink(args.title, args.description, args.payload, "", args.currency, args.prices, {
        subscription_period: args.subscriptionPeriod,
      }),
    answerPreCheckoutQuery: (id, ok, errorMessage) =>
      api.answerPreCheckoutQuery(id, ok, errorMessage ? { error_message: errorMessage } : undefined),
    refundStarPayment: (userId, chargeId) => api.refundStarPayment(userId, chargeId),
    editUserStarSubscription: (userId, chargeId, isCanceled) =>
      api.editUserStarSubscription(userId, chargeId, isCanceled),
    createChatInviteLink: (args) =>
      api.createChatInviteLink(args.chatId, {
        name: args.name,
        expire_date: args.expireDate,
        member_limit: args.memberLimit,
        creates_join_request: args.createsJoinRequest,
      }),
    createChatSubscriptionInviteLink: (args) =>
      api.createChatSubscriptionInviteLink(args.chatId, args.subscriptionPeriod, args.subscriptionPrice, {
        name: args.name,
      }),
    approveChatJoinRequest: (chatId, userId) => api.approveChatJoinRequest(chatId, userId),
    declineChatJoinRequest: (chatId, userId) => api.declineChatJoinRequest(chatId, userId),
    banChatMember: (chatId, userId) => api.banChatMember(chatId, userId),
    unbanChatMember: (chatId, userId, onlyIfBanned) =>
      api.unbanChatMember(chatId, userId, onlyIfBanned ? { only_if_banned: true } : undefined),
    sendMessage: (chatId, text) => api.sendMessage(chatId, text),
    sendRichMessage: typeof api.sendRichMessage === "function"
      ? (chatId, rich, extra) => (api.sendRichMessage as (chatId: number | string, rich: unknown, extra?: unknown) => Promise<unknown>)(chatId, rich, extra)
      : undefined,
    getChatMember: typeof api.getChatMember === "function"
      ? async (chatId, userId) => (await (api.getChatMember as (chatId: number | string, userId: number) => Promise<unknown>)(chatId, userId)) as Record<string, unknown>
      : undefined,
    getChatMemberCount: typeof api.getChatMemberCount === "function"
      ? async (chatId) => Number(await (api.getChatMemberCount as (chatId: number | string) => Promise<unknown>)(chatId))
      : undefined,
    getChat: typeof api.getChat === "function"
      ? async (chatId) => (await (api.getChat as (chatId: number | string) => Promise<{ title?: string; type?: string }>)(chatId))
      : undefined,
    getMe: typeof api.getMe === "function"
      ? async () => (await (api.getMe as () => Promise<{ id: number }>)())
      : undefined,
  };
}

export function createMockTelegram(overrides: Partial<TelegramApi> = {}): TelegramApi & { calls: Array<{ method: string; args: unknown }> } {
  const calls: Array<{ method: string; args: unknown }> = [];
  const record = (method: string, args: unknown) => {
    calls.push({ method, args });
  };
  const api: TelegramApi & { calls: typeof calls } = {
    calls,
    sendInvoice: async (args) => {
      record("sendInvoice", args);
      return { message_id: calls.length };
    },
    createInvoiceLink: async (args) => {
      record("createInvoiceLink", args);
      return `https://t.me/invoice/${args.payload}`;
    },
    answerPreCheckoutQuery: async (id, ok, errorMessage) => {
      record("answerPreCheckoutQuery", { id, ok, errorMessage });
      return true;
    },
    refundStarPayment: async (userId, chargeId) => {
      record("refundStarPayment", { userId, chargeId });
      return true;
    },
    editUserStarSubscription: async (userId, chargeId, isCanceled) => {
      record("editUserStarSubscription", { userId, chargeId, isCanceled });
      return true;
    },
    createChatInviteLink: async (args) => {
      record("createChatInviteLink", args);
      return { invite_link: `https://t.me/+invite${calls.length}` };
    },
    createChatSubscriptionInviteLink: async (args) => {
      record("createChatSubscriptionInviteLink", args);
      return { invite_link: `https://t.me/+sub${calls.length}` };
    },
    approveChatJoinRequest: async (chatId, userId) => {
      record("approveChatJoinRequest", { chatId, userId });
      return true;
    },
    declineChatJoinRequest: async (chatId, userId) => {
      record("declineChatJoinRequest", { chatId, userId });
      return true;
    },
    banChatMember: async (chatId, userId) => {
      record("banChatMember", { chatId, userId });
      return true;
    },
    unbanChatMember: async (chatId, userId, onlyIfBanned) => {
      record("unbanChatMember", { chatId, userId, onlyIfBanned });
      return true;
    },
    sendMessage: async (chatId, text) => {
      record("sendMessage", { chatId, text });
      return true;
    },
    sendRichMessage: async (chatId, rich, extra) => {
      record("sendRichMessage", { chatId, rich, extra });
      return { message_id: calls.length };
    },
    getChatMember: async (chatId, userId) => {
      record("getChatMember", { chatId, userId });
      return {
        status: "administrator",
        can_invite_users: true,
        can_restrict_members: true,
        user: { id: userId, is_bot: true },
      };
    },
    getChatMemberCount: async (chatId) => {
      record("getChatMemberCount", { chatId });
      return 3;
    },
    getChat: async (chatId) => {
      record("getChat", { chatId });
      return { title: "VIP channel", type: "channel" };
    },
    getMe: async () => {
      record("getMe", {});
      return { id: 1 };
    },
    ...overrides,
  };
  return api;
}
