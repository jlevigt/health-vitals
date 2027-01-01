import { useQueryClient } from "@tanstack/react-query";
import {
  ChevronDown,
  FileText,
  FolderOpen,
  LayoutDashboard,
  LogOut,
  Menu,
  Upload,
  X,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { invalidateFileDependentQueries } from "@/api/queries";
import { BrandLogo } from "@/components/brand/BrandLogo";
import { LanguageSwitcher } from "@/components/LanguageSwitcher";
import { UploadModal } from "@/components/UploadModal";
import { Button } from "@/components/ui";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/utils/cn";

export interface MainLayoutProps {
  headerActions?: React.ReactNode;
}

const NAV_ITEMS = [
  { to: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { to: "/reports", key: "reports", icon: FileText },
  { to: "/files", key: "files", icon: FolderOpen },
] as const;

const DRAWER_NAV_ITEMS = [
  { to: "/dashboard", key: "dashboard", icon: LayoutDashboard },
  { to: "/files", key: "files", icon: FolderOpen },
  { to: "/reports", key: "reports", icon: FileText },
] as const;

export const MainLayout: React.FC<MainLayoutProps> = ({ headerActions }) => {
  const { t } = useTranslation("common");
  const { user, logout } = useAuth();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [isUserMenuOpen, setIsUserMenuOpen] = useState(false);
  const [isUploadOpen, setIsUploadOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const drawerCloseRef = useRef<HTMLButtonElement>(null);
  const userMenuButtonRef = useRef<HTMLButtonElement>(null);

  const isFilesRoute = location.pathname === "/files";
  const userInitial = user?.name?.[0]?.toUpperCase() || user?.email?.[0]?.toUpperCase() || "U";
  const displayName = user?.name?.trim() || user?.email || t("userMenu.account");

  useEffect(() => {
    if (!isDrawerOpen) {
      return;
    }
    drawerCloseRef.current?.focus();
  }, [isDrawerOpen]);

  useEffect(() => {
    if (!isDrawerOpen && !isUserMenuOpen) {
      return;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") {
        return;
      }
      if (isDrawerOpen) {
        setIsDrawerOpen(false);
        menuButtonRef.current?.focus();
      } else if (isUserMenuOpen) {
        setIsUserMenuOpen(false);
        userMenuButtonRef.current?.focus();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isDrawerOpen, isUserMenuOpen]);

  return (
    <div className="min-h-screen flex flex-col bg-surface">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-2 focus:rounded-md focus:bg-primary focus:text-on-primary focus:text-xs focus:font-semibold focus:shadow-lg"
      >
        {t("nav.skipToContent")}
      </a>

      {/* 52px Top Workbench Bar */}
      <header className="sticky top-0 h-[52px] shrink-0 bg-surface-elevated border-b border-outline-variant px-3 sm:px-4 lg:px-6 flex justify-between items-center z-20">
        <div className="flex items-center gap-3 lg:gap-6 min-w-0">
          <button
            ref={menuButtonRef}
            type="button"
            onClick={() => setIsDrawerOpen((prev) => !prev)}
            aria-label={isDrawerOpen ? t("nav.closeMenu") : t("nav.openMenu")}
            aria-expanded={isDrawerOpen}
            className="md:hidden p-1.5 -ml-1.5 text-on-surface-variant hover:text-on-surface hover:bg-surface-variant rounded-md transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
          >
            {isDrawerOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>

          <NavLink
            to="/dashboard"
            className="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30 focus-visible:ring-offset-1"
          >
            <BrandLogo size="sm" badge={t("brand.workbench")} />
          </NavLink>

          {/* Primary Desktop Navigation */}
          <nav
            aria-label={t("nav.workspace")}
            className="hidden md:flex items-center gap-1 border-l border-outline-variant pl-4"
          >
            {NAV_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                className={({ isActive }) =>
                  cn(
                    "inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap border",
                    isActive
                      ? "bg-primary-soft text-on-primary-container border-primary-container"
                      : "text-on-surface-variant border-transparent hover:bg-surface-variant hover:text-on-surface",
                  )
                }
              >
                <item.icon className="w-3.5 h-3.5 shrink-0" />
                <span>{t(`nav.${item.key}`)}</span>
              </NavLink>
            ))}
          </nav>
        </div>

        {/* Right Utility Controls */}
        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {headerActions ?? <LanguageSwitcher variant="subtle" />}

          {!isFilesRoute && (
            <Button
              size="sm"
              onClick={() => setIsUploadOpen(true)}
              className="hidden sm:inline-flex gap-1.5 whitespace-nowrap"
            >
              <Upload className="w-3.5 h-3.5 shrink-0" />
              <span>{t("nav.uploadPdf")}</span>
            </Button>
          )}

          {/* User Dropdown */}
          <div className="relative">
            <button
              ref={userMenuButtonRef}
              type="button"
              onClick={() => setIsUserMenuOpen((prev) => !prev)}
              aria-expanded={isUserMenuOpen}
              aria-haspopup="menu"
              className="flex items-center gap-2 pl-1 pr-2 py-1 rounded-md border border-transparent hover:border-outline-variant hover:bg-surface-variant transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30"
            >
              <div
                aria-hidden="true"
                className="w-7 h-7 rounded-full bg-primary-soft border border-primary-container text-on-primary-container font-mono font-semibold text-xs flex items-center justify-center shrink-0"
              >
                {userInitial}
              </div>
              <span className="hidden lg:block text-xs font-medium text-on-surface max-w-[120px] truncate">
                {displayName}
              </span>
              <span className="sr-only">{t("userMenu.openMenu")}</span>
              <ChevronDown
                aria-hidden="true"
                className={cn(
                  "w-3.5 h-3.5 text-on-surface-variant transition-transform duration-150",
                  isUserMenuOpen && "rotate-180",
                )}
              />
            </button>

            {isUserMenuOpen && (
              <>
                <button
                  type="button"
                  tabIndex={-1}
                  aria-label={t("actions.close")}
                  onClick={() => setIsUserMenuOpen(false)}
                  className="fixed inset-0 z-10 cursor-default bg-transparent"
                />
                <div
                  role="menu"
                  className="absolute right-0 top-11 w-60 bg-surface-elevated rounded-lg shadow-lg border border-outline-variant z-20 py-1"
                >
                  <div className="px-3.5 py-2.5 border-b border-outline-variant">
                    <p className="text-xs font-semibold text-on-surface truncate">
                      {user?.name || t("userMenu.user")}
                    </p>
                    <p className="text-caption font-mono text-on-surface-variant truncate mt-0.5">
                      {user?.email}
                    </p>
                  </div>
                  <div className="p-1">
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        setIsUploadOpen(true);
                      }}
                      className="sm:hidden w-full text-left px-2.5 py-2 rounded-md text-xs font-medium text-on-surface hover:bg-surface-variant transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <Upload className="w-3.5 h-3.5 text-primary" />
                      {t("nav.uploadPdf")}
                    </button>
                    <button
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setIsUserMenuOpen(false);
                        logout();
                      }}
                      className="w-full text-left px-2.5 py-2 rounded-md text-xs font-medium text-error hover:bg-error-container transition-colors flex items-center gap-2 cursor-pointer"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      {t("userMenu.signOut")}
                    </button>
                  </div>
                </div>
              </>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Navigation Drawer */}
      {isDrawerOpen && (
        <div className="fixed inset-0 z-30 flex md:hidden">
          <button
            type="button"
            tabIndex={-1}
            aria-label={t("nav.closeMenu")}
            onClick={() => setIsDrawerOpen(false)}
            className="fixed inset-0 bg-on-surface/45 backdrop-blur-xs cursor-default"
          />
          <aside
            role="dialog"
            aria-modal="true"
            aria-label={t("nav.workspace")}
            className="relative z-10 w-64 max-w-[82vw] h-full bg-surface-elevated border-r border-outline-variant flex flex-col"
          >
            <div className="h-[52px] px-4 border-b border-outline-variant flex items-center justify-between">
              <BrandLogo size="sm" />
              <button
                ref={drawerCloseRef}
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label={t("nav.closeMenu")}
                className="p-1.5 rounded-md text-on-surface-variant hover:text-on-surface hover:bg-surface-variant transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <nav aria-label={t("nav.workspace")} className="p-3 space-y-1 flex-1">
              {DRAWER_NAV_ITEMS.map((item) => (
                <NavLink
                  key={item.to}
                  to={item.to}
                  onClick={() => setIsDrawerOpen(false)}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-2.5 px-3 py-2 rounded-md text-sm font-medium transition-colors border",
                      isActive
                        ? "bg-primary-soft text-on-primary-container border-primary-container font-semibold"
                        : "text-on-surface-variant border-transparent hover:bg-surface-variant hover:text-on-surface",
                    )
                  }
                >
                  <item.icon className="w-4 h-4 shrink-0" />
                  <span>{t(`nav.${item.key}`)}</span>
                </NavLink>
              ))}
            </nav>

            <div className="p-3 border-t border-outline-variant">
              <Button
                size="sm"
                className="w-full"
                onClick={() => {
                  setIsDrawerOpen(false);
                  setIsUploadOpen(true);
                }}
              >
                <Upload className="w-3.5 h-3.5" />
                {t("nav.uploadPdf")}
              </Button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Viewport */}
      <main
        id="main-content"
        tabIndex={-1}
        className="flex-1 min-w-0 bg-surface focus:outline-none"
      >
        <div className="max-w-[1440px] mx-auto px-3.5 sm:px-5 lg:px-6 py-3 lg:py-3.5">
          <Outlet />
        </div>
      </main>

      <UploadModal
        isOpen={isUploadOpen}
        onClose={() => setIsUploadOpen(false)}
        onUploadComplete={() => {
          void invalidateFileDependentQueries(queryClient);
        }}
      />
    </div>
  );
};
