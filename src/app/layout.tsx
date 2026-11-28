import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, Montserrat, Open_Sans } from "next/font/google";
import { ThemeProvider } from "@/components/providers/theme-provider";
import { QueryProvider } from "@/components/providers/query-provider";
import "./globals.css";

const openSans = Open_Sans({ subsets: ["latin"], variable: "--font-open-sans", weight: ["400", "500", "600", "700"] });
const montserrat = Montserrat({ subsets: ["latin"], variable: "--font-montserrat", weight: ["500", "600", "700"] });
const mono = IBM_Plex_Mono({ subsets: ["latin"], variable: "--font-mono", weight: ["400", "500"] });

export const metadata: Metadata = {
  title: "MANISA · PulsoAI",
  description: "Centro de control ejecutivo para agentes IA y automatizaciones.",
  icons: {
    icon: [
      { url: "/manisa-icon.png", type: "image/png", sizes: "152x152" },
      { url: "/manisa-favicon.png", type: "image/png", sizes: "32x32" },
    ],
    shortcut: "/manisa-favicon.png",
    apple: "/manisa-icon.png",
  },
};

export const viewport: Viewport = {
  themeColor: "#cc5a0d",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
  <html lang="es" suppressHydrationWarning>
    <body className={`${openSans.variable} ${montserrat.variable} ${mono.variable} font-sans`}>
      <ThemeProvider>
        <QueryProvider>
          {children}
        </QueryProvider>
      </ThemeProvider>
    </body>
  </html>
  );
}
