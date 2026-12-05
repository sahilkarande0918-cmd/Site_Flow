import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Toaster } from "sonner";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "SiteFlow", template: "%s | SiteFlow" },
  description:
    "SiteFlow tracks every construction drawing from first draft to site: who has it, what is late, which revision is current and what happens next.",
};
// Every page carries a fresh security nonce, so none may be rendered ahead of time at build.
export const dynamic = "force-dynamic";
export const viewport: Viewport = { themeColor: "#E9E8E5", width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-IN" className={GeistSans.variable}>
      <body>
        {children}
        <Toaster
          position="top-center"
          toastOptions={{
            classNames: {
              toast: "!rounded-2xl !border-0 !bg-ink !text-white !shadow-lg !font-sans",
              error: "!bg-overdue !text-overdue-ink",
            },
          }}
        />
      </body>
    </html>
  );
}
