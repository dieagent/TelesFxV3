export type CardTheme = {
  background: string;
  gradientFrom: string;
  glass: string;
  line: string;
  text: string;
  muted: string;
  accent: string;
  positive: string;
  negative: string;
  highlight: string;
  fontFamily: string;
  logoText: string;
  logoUrl: string;
};

export type CardTemplate = {
  kind: string;
  layout: "hero" | "stats" | "list" | "calendar" | "chart" | "result";
  width: number;
  height: number;
  fields: string[];
  copy: Record<string, string>;
  emoji: Record<string, string>;
};

export type CardPayload = {
  sample: boolean;
  values: Record<string, unknown>;
  series?: number[];
  positive?: boolean | null;
};
