import type { CopyButton } from "@/lib/copy/types";

export type DeskPhoto = {
  buffer: Buffer;
  filename: string;
};

export type DeskScreen = {
  id: string;
  parent: string | null;
  html: string;
  buttons: CopyButton[][];
  photo?: DeskPhoto;
  protect?: boolean;
};

export type NavButton = {
  id: string;
  label: string;
  emoji: string;
  callback: string;
  enabled: boolean;
};

export type MenuConfig = {
  chartTimeframes: string[];
  home: {
    hubs: NavButton[];
    footer: NavButton[];
    cta: Record<string, { label: string; callback: string }>;
  };
};
