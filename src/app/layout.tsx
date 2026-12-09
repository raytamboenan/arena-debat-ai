import type { Metadata } from "next";
import { Fraunces, Inter, JetBrains_Mono } from "next/font/google";
import SiteHeader from "@/components/SiteHeader";
import "./globals.css";

const fraunces = Fraunces({ variable: "--font-fraunces", subsets: ["latin"], axes: ["opsz"], style: ["normal", "italic"] });
const inter = Inter({ variable: "--font-inter", subsets: ["latin"] });
const jetbrains = JetBrains_Mono({ variable: "--font-jetbrains", subsets: ["latin"] });

export const metadata: Metadata = {
  title: "Arena Debat AI — Debat Manual (Copy-Paste) & Debat Otomatis (Custom API)",
  description:
    "Sistem debat dua AI dengan panel juri 5 indikator (0–100): tersedia Mode Debat Manual (Copy-Paste Prompt) dan Mode Debat Otomatis dengan koneksi API AI kustom.",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="id" className={`${fraunces.variable} ${inter.variable} ${jetbrains.variable}`}>
      <body>
        <SiteHeader />
        <main className="page">
          <div className="container">{children}</div>
        </main>
      </body>
    </html>
  );
}
