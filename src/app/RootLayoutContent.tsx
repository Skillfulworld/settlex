"use client";
import { usePathname } from "next/navigation";
import { BottomNavigation, DesktopTopNav, WalletHeader, BrandLogo } from "@/components/ui";
import { ContactProvider } from "@/context/ContactContext";
import { WalletProvider } from "@/context/WalletContext";
import { AuthProvider } from "@/context/AuthContext";
import { PennyLauncher } from "@/components/penny/PennyLauncher";
import { ActivityReporter } from "@/components/ActivityReporter";
import { TaskNotifier } from "@/components/TaskNotifier";

export default function RootLayoutContent({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isLanding = pathname === '/';

  return (
    <WalletProvider>
      <AuthProvider>
      <ContactProvider>
        {/* Desktop top nav — hidden on mobile */}
        {!isLanding && <DesktopTopNav />}

        {isLanding ? (
          // Landing page — full width, no shell
          <>
            <main>{children}</main>
            <PennyLauncher mode="visitor" />
          </>
        ) : (
          // App pages — mobile: single column with header; desktop: full height, no extra header
          <main className="min-h-[calc(100dvh-65px)] bg-[var(--md-sys-color-background)]">
            {/* Mobile-only compact header (logo + wallet) */}
            <header className="min-[900px]:hidden px-4 py-3 flex items-center justify-between bg-[var(--md-sys-color-background)] border-b border-[#E7E5F6]">
              <BrandLogo />
              <WalletHeader />
            </header>

            {/* Page content — children wrap themselves in PageLayout on desktop */}
            {children}

            <BottomNavigation />
            <PennyLauncher />
            <ActivityReporter />
            <TaskNotifier />
          </main>
        )}
      </ContactProvider>
      </AuthProvider>
    </WalletProvider>
  );
}
