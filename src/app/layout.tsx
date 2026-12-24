import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "FARM FREEZ — Pricing Team System",
  description: "Serverless Export Pricing, Telegram Bots & PDF Quotation System",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="ar" dir="rtl">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
