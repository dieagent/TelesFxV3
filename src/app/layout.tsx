import type { ReactNode } from "react";

export const metadata = {
  title: "Teles Fx V3",
  description: "Telegram trading intelligence desk for TELES ADS",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body style={{ margin: 0, background: "#0b0f14", color: "#f4efe4", fontFamily: "Georgia, serif" }}>{children}</body>
    </html>
  );
}
