import type { Metadata, Viewport } from "next";
import { Inter, Manrope } from "next/font/google";
import "./globals.css";

const inter = Inter({
  subsets: ["latin"],
  variable: "--font-inter",
  display: "swap",
});

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-manrope",
  weight: ["300", "400", "500", "600", "700", "800"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "MediAssist — Le cabinet médical réinventé",
  description:
    "MediAssist : la plateforme de gestion de cabinet médical. Dossiers patients, rendez-vous, consultations, OCR CIN, résumés IA, assistant WhatsApp, médicaments et analyses — réunis dans une expérience interactive.",
  keywords: [
    "MediAssist",
    "cabinet médical",
    "gestion médicale",
    "dossier patient",
    "rendez-vous",
    "OCR CIN",
    "assistant WhatsApp",
  ],
  authors: [{ name: "MediAssist" }],
  openGraph: {
    title: "MediAssist — Le cabinet médical réinventé",
    description:
      "Une expérience 3D immersive pour découvrir la plateforme MediAssist.",
    type: "website",
    locale: "fr_FR",
  },
};

export const viewport: Viewport = {
  themeColor: "#06101f",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="fr" className={`${inter.variable} ${manrope.variable}`}>
      <body>{children}</body>
    </html>
  );
}
