import "./globals.css";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "AgentSearch — deal-flow intelligence",
  description: "An AI agent that reads X/Twitter for VC deal-flow signal.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
