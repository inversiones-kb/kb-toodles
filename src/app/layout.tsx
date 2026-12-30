import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import "@/app/globals.css";
import { Providers } from "./providers";
import { Toaster } from "sonner";
import { AuthProvider } from "./context/AuthProvider";

const poppins = Poppins({
  variable: "--font-poppins",
  weight: ["100", "200", "300", "400", "500", "600", "700", "800", "900"],
  subsets: ["latin"],
  display: "swap",
});

export const metadata: Metadata = {
  title: "Project Toodles",
  description: "Todas las herramientas que necesita un local comercial.",
  manifest: "/manifest.webmanifest",
  icons: { apple: "/icon-192.png" },
};

// The status bar takes the app's background so an installed app has no visible edge.
export const viewport: Viewport = { themeColor: "#121212" };

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="dark">
      <body className="">
        <Providers>
          {/* "!" because the library's own styles are more specific. Only the icon carries the color. */}
          <Toaster
            position="top-center"
            theme="dark"
            // Short: a notice should not sit over what she is doing. The ones with a button say their own time.
            duration={2500}
            toastOptions={{
              classNames: {
                toast: "!font-sans !gap-2.5 !rounded-2xl !border-light/10 !bg-layer-3 !text-light !shadow-xl !shadow-black/40",
                description: "!text-soft-light",
                actionButton: "!h-8 !rounded-full !bg-primary !px-3.5 !text-xs !font-medium !text-light",
                cancelButton: "!h-8 !rounded-full !bg-light/10 !px-3.5 !text-xs !text-light",
                success: "[&_[data-icon]]:text-success",
                error: "[&_[data-icon]]:text-error",
                warning: "[&_[data-icon]]:text-warning",
              },
            }}
          />

          <AuthProvider>{children}</AuthProvider>
        </Providers>
      </body>
    </html>
  );
}
