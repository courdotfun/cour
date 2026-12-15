import type { Metadata, Viewport } from "next";
import Script from "next/script";
import { headers } from "next/headers";
import "@/styles/globals.css";
import { OG_ALT, OG_DESC, OG_IMAGE_PATH, OG_TITLE, SITE, TWITTER_SITE } from "@/lib/seo/og";
import { Header } from "@/components/shell/Header";
import { ThemeScript } from "@/components/shell/ThemeScript";
import { StageFit } from "@/components/shell/StageFit";
import { LiveToasts } from "@/components/shell/LiveToasts";
import { OnboardingTour } from "@/components/shell/OnboardingTour";
import { BottomNav } from "@/components/shell/BottomNav";
import { RiskGate } from "@/components/shell/RiskGate";
import { HashRedirect } from "@/components/shell/HashRedirect";
import { WalletModal } from "@/components/wallet/WalletModal";
import { ScanModal } from "@/components/wallet/ScanModal";

// Link previews (lib/seo/og.ts). v8 pages get the same tags from app/v8doc/route.ts.
const OG_IMG = { url: OG_IMAGE_PATH, width: 1200, height: 630, alt: OG_ALT, type: "image/png" };
export const metadata: Metadata = {
  title: "COUR — Launch tokens paired with stocks & crypto on Elysium",
  description: OG_DESC,
  metadataBase: new URL(SITE),
  openGraph: { title: OG_TITLE, description: OG_DESC, url: SITE, siteName: "COUR", type: "website", images: [OG_IMG] },
  twitter: { card: "summary_large_image", site: TWITTER_SITE, title: OG_TITLE, description: OG_DESC, images: [OG_IMG] },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // env(safe-area-inset-*) needs this on iPhone (notch / home bar)
  themeColor: "#0b0f14",
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Exact fonts v8 uses — required for pixel-identical text metrics. */}
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=Fredoka:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500;700&display=swap"
          rel="stylesheet"
        />
        {/* v8 design CSS, served verbatim (see styles/globals.css note). */}
        <link rel="stylesheet" href="/v8.css" />
      </head>
      <body>
        <ThemeScript nonce={nonce} />
        <div id="stage">
          <Header />
          <main>{children}</main>
        </div>
        {/* Body child like v8 (.navbar's position:fixed must not sit inside the scaled #stage,
            or it pins to the stage bottom instead of floating at the viewport bottom). */}
        <BottomNav />
        <StageFit />
        <LiveToasts />
        <OnboardingTour />
        {/* Default token-avatar "Oink" look — dresses un-logo'd `.ava` after hydration,
            exactly like design/cour-v8.html. Not the user-owned Oink Collection. */}
        <Script src="/oink-ava.js" strategy="afterInteractive" nonce={nonce} />
        {/* Procedural Web-Audio SFX (ported from v8). Defaults OFF; #sndBtn toggles. */}
        <Script src="/oink-sfx.js" strategy="afterInteractive" nonce={nonce} />
        {/* Oink support mascot + chat (bubble greeting). Markup ported from v8; all
            answer content rewritten for accuracy — see docs/FRONTEND_CHANGES.md. */}
        <Script src="/oink-mascot.js" strategy="afterInteractive" nonce={nonce} />
        {/* v8 end-of-page "Oink run" strip on Home (decorative; verbatim, see public/end-run.js). */}
        <Script src="/end-run.js" strategy="afterInteractive" nonce={nonce} />
        <RiskGate />
        <WalletModal />
        <ScanModal />
        <HashRedirect />
      </body>
    </html>
  );
}
