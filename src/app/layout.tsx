import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Interview Assist App — Voice Interview Assistant",
  description:
    "Real-time AI voice interview assistant built with Electron, React/Next.js, Node.js WebSocket, STT, and OpenAI.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body>{children}</body>
    </html>
  );
}
