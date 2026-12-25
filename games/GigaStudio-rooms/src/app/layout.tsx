import { cn } from "@/lib/utils";
import { GeistMono } from "geist/font/mono";
import { GeistSans } from "geist/font/sans";
import type { Metadata, Viewport } from "next";
import { ThemeProvider } from "@/components/theme-provider";
import "./globals.css";

// сборка CrazyGames: английский по умолчанию (требование площадки)
const CRAZY = process.env.NEXT_PUBLIC_PLATFORM === "crazygames";

// путь относительный: на площадке игра открывается из подпапки, от корня сайта иконка давала бы 404
const icons = { icon: "./icon.svg" };

export const metadata: Metadata = CRAZY
  ? {
      icons,
      title: "Steel Frontier: top-down tank battle",
      description:
        "Arcade tank battle in the browser: drive with WASD, aim the turret with the mouse, LMB to fire. Enemy waves, cover and explosive barrels.",
    }
  : {
      icons,
      title: "Стальной Рубеж — танковый бой с видом сверху",
      description:
        "Аркадный танковый бой в браузере: корпус на WASD, башня по мыши, ЛКМ — огонь. Волны противников, укрытия и взрывные бочки.",
    };

// игра на весь экран: без масштабирования жестами и двойным касанием
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: "cover",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang={CRAZY ? "en" : "ru"} suppressHydrationWarning>
      {/* CrazyGames: SDK подключается в <head> до кода игры (docs.crazygames.com/sdk/intro) */}
      {CRAZY && (
        <head>
          <script id="crazygames-sdk" src="https://sdk.crazygames.com/crazygames-sdk-v3.js" async />
        </head>
      )}
      <body
        className={cn(
          "min-h-screen bg-background font-sans antialiased",
          GeistSans.variable,
          GeistMono.variable
        )}
      >
        <ThemeProvider
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {children}
        </ThemeProvider>
      </body>
    </html>
  );
}
