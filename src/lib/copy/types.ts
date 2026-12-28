export type CopyButton = {
  text: string;
  callback_data?: string;
  url?: string;
  copy_text?: { text: string } | string;
  style?: "primary" | "success" | "danger" | "link";
  disabled?: boolean;
  icon_key?: string;
};

export type CopyTemplate = {
  key: string;
  section: string;
  type: "text" | "caption" | "rich" | string;
  media?: string;
  parse_mode: "HTML" | null;
  body: string;
  buttons?: CopyButton[][];
  rich?: {
    method?: string;
    rich_message?: Record<string, unknown>;
  };
  placeholders?: string[];
  notes?: string;
};

export type CopyCatalog = {
  locale: string;
  fallback_locale: string;
  limits: {
    text: number;
    caption: number;
    rich_text: number;
    callback_data_bytes: number;
  };
  messages: CopyTemplate[];
};

export type CopyValues = Record<string, string | number | null | undefined>;

export type CopyLists = Record<string, CopyValues[]>;

export type RenderedCopy = {
  key: string;
  text: string;
  parseMode: "HTML" | null;
  buttons: CopyButton[][];
  rich: Record<string, unknown> | null;
  richHtml: string;
  fallbackHtml: string;
  type: string;
};
