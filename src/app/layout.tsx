import type { Metadata } from "next";
import { Hind_Siliguri, Inter, Noto_Sans_Bengali, Plus_Jakarta_Sans } from "next/font/google";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages } from "next-intl/server";
import { SiteFavicon } from "@/components/SiteFavicon";
import { BRAND } from "@/lib/brand";
import { readSession } from "@/lib/auth";
import { getCompanyAppearance, resolveAppearance } from "@/lib/access/server";
import { appearanceCssVars, DEFAULT_APPEARANCE, type AppearanceState } from "@/lib/themes";
import "./globals.css";

const inter = Inter({
  variable: "--font-en",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800"],
  display: "swap",
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: "--font-display-en",
  subsets: ["latin"],
  weight: ["500", "600", "700", "800"],
  display: "swap",
});

const hindSiliguri = Hind_Siliguri({
  variable: "--font-bn",
  subsets: ["bengali", "latin"],
  weight: ["400", "500", "600", "700"],
  display: "swap",
});

const notoBengaliDisplay = Noto_Sans_Bengali({
  variable: "--font-display-bn",
  subsets: ["bengali", "latin"],
  weight: ["600", "700"],
  display: "swap",
});

export const viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 5,
  viewportFit: "cover",
};

export const metadata: Metadata = {
  title: {
    default: `${BRAND.appName} — ${BRAND.subtitleEn}`,
    template: `%s | ${BRAND.appName}`,
  },
  description: BRAND.description,
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.png", type: "image/png" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/api/favicon", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
    apple: "/apple-icon.png",
  },
};

export default async function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  await getLocale();
  const messages = await getMessages();

  let appearance: AppearanceState = DEFAULT_APPEARANCE;
  try {
    const session = await readSession();
    if (session) {
      appearance = (await resolveAppearance(session.id)).effective;
    } else {
      appearance = await getCompanyAppearance();
    }
  } catch {
    appearance = DEFAULT_APPEARANCE;
  }
  const cssVars = appearanceCssVars(appearance) as React.CSSProperties;

  return (
    <html
      lang="en-GB"
      suppressHydrationWarning
      data-theme={appearance.theme}
      data-motion={appearance.motion ? "on" : "off"}
      data-glass={appearance.glass ? "on" : "off"}
      style={cssVars}
      className={`${inter.variable} ${plusJakarta.variable} ${hindSiliguri.variable} ${notoBengaliDisplay.variable} h-full`}
    >
      <body className="min-h-full antialiased" suppressHydrationWarning>
        <NextIntlClientProvider locale="en" messages={messages} timeZone="Asia/Dhaka">
          <div className="app-motion-bg" aria-hidden="true">
            <span />
            <span />
            <span />
          </div>
          <SiteFavicon />
          <div className="relative z-10 min-h-full">{children}</div>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
