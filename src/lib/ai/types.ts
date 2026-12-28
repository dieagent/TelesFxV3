export type AiTask =
  | "qa"
  | "commentary"
  | "news"
  | "support"
  | "moderation"
  | "analysis"
  | "owner_report"
  | "brief"
  | "copilot";

export type AiProviderName = "groq" | "openrouter";

export type ChatMessage = {
  role: "system" | "user" | "assistant" | "tool";
  content: string;
  tool_call_id?: string;
  name?: string;
};

export type AiTool = {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
};

export type AiResult = {
  text: string;
  provider: AiProviderName | "none";
  model: string;
  cached: boolean;
  unavailable?: boolean;
};
