import type { Metadata, Viewport } from "next";
import { Poppins } from "next/font/google";
import { Providers } from "../../providers";
import CustomNavbar from "@/components/general/Navbar";
import RoleGuard from "@/components/auth/RoleGuard";

const poppins = Poppins({
  variable: "--font-poppins",
  weight: ["100", "200", "300", "500", "600", "700", "800", "900"],
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "Project Toodles",
  description: "Todas las herramientas que necesita un local comercial.",
};

// The on-screen keyboard shrinks the page instead of covering the chat's input.
export const viewport: Viewport = { width: "device-width", initialScale: 1, interactiveWidget: "resizes-content" };

export default function DashboardLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <RoleGuard allowedRoles={["ADMIN", "STORE_ADMIN"]}>
      <div
        data-app-shell
        /* className={`${poppins.variable} gap-5 p-5 bg-background h-dvh text-light grid grid-cols-12`} */
        className={`${poppins.variable} gap-5 p-5 bg-background h-dvh text-light flex max-sm:flex-col-reverse print:block print:h-auto print:bg-white print:p-0 max-sm:has-[[data-chat]]:gap-0 max-sm:has-[[data-chat]]:p-0`}
      >
        <CustomNavbar />
        <div className="flex-1 overflow-hidden w-full h-[calc(100dvh-2.5rem)] max-h-full relative print:h-auto print:overflow-visible max-sm:has-[[data-chat]]:h-dvh">
          {children}
        </div>
      </div>
    </RoleGuard>
  );
}
