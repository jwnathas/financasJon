"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useTheme } from "next-themes";
import {
  LayoutGrid,
  Upload,
  TrendingUp,
  Send,
  History,
  Plus,
  Sun,
  Moon,
} from "lucide-react";
import { QuickEntryModal } from "./quick-entry-modal";
import { BrandLogo } from "./brand-logo";
import { formatDateBR } from "@/lib/domain/money";

const NAV_ITEMS = [
  { href: "/", label: "Início", crumb: "INÍCIO", icon: LayoutGrid },
  { href: "/importar", label: "Importar", crumb: "IMPORTAR", icon: Upload },
  { href: "/projecao", label: "Projeção", crumb: "PROJEÇÃO", icon: TrendingUp },
  { href: "/viagem", label: "Europa", crumb: "EUROPA", icon: Send },
  { href: "/historico", label: "Rotinas", crumb: "ROTINAS", icon: History },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const { resolvedTheme, setTheme } = useTheme();
  const [quickOpen, setQuickOpen] = useState(false);
  const [refDateLabel, setRefDateLabel] = useState<string>("");

  const isAuthPage = pathname === "/login";

  useEffect(() => {
    if (isAuthPage) return;
    let active = true;
    const loadRefDate = async () => {
      try {
        const res = await fetch("/api/dashboard", { cache: "no-store" });
        if (!res.ok) return;
        const json = await res.json();
        if (active && json.dashboard?.clocks?.referenceDate) {
          setRefDateLabel(formatDateBR(json.dashboard.clocks.referenceDate));
        }
      } catch {
        // Silencioso se offline/não autenticado
      }
    };
    loadRefDate();
    window.addEventListener("finops:refresh", loadRefDate);
    return () => {
      active = false;
      window.removeEventListener("finops:refresh", loadRefDate);
    };
  }, [isAuthPage]);

  if (isAuthPage) {
    return <>{children}</>;
  }

  const currentNav = NAV_ITEMS.find((n) => n.href === pathname) ?? NAV_ITEMS[0];

  const toggleTheme = () => {
    setTheme(resolvedTheme === "dark" ? "light" : "dark");
  };

  return (
    <div className="min-h-screen flex flex-col lg:flex-row bg-[var(--bg-app)] text-[var(--text-primary)]">
      {/* Desktop Sidebar — 240px fiel ao Figma */}
      <aside className="hidden lg:flex lg:flex-col lg:w-[240px] lg:fixed lg:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-sidebar)] z-30">
        {/* Brand */}
        <div className="px-5 pt-6 pb-5 flex items-center gap-3">
          <BrandLogo size="md" />
          <div className="min-w-0">
            <p className="text-[15px] font-bold tracking-tight leading-tight">FinOps Pessoal</p>
            <p className="text-[10px] font-semibold tracking-[0.09em] uppercase text-[var(--text-muted)] mt-0.5">
              CONTROLE FINANCEIRO
            </p>
          </div>
        </div>

        {/* Navigation */}
        <div className="px-3 flex-1">
          <p className="px-3 pb-2 text-[10px] font-semibold tracking-[0.09em] uppercase text-[var(--text-muted)]">
            ESPAÇO PESSOAL
          </p>
          <nav className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center justify-between px-3.5 h-11 rounded-xl text-sm font-medium transition ${
                    active
                      ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]/60 hover:text-[var(--text-primary)]"
                  }`}
                >
                  <span className="flex items-center gap-3">
                    <Icon
                      className={`h-[18px] w-[18px] shrink-0 ${
                        active ? "text-emerald-500 dark:text-emerald-400" : ""
                      }`}
                    />
                    <span>{item.label}</span>
                  </span>
                  {active && (
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 dark:bg-emerald-400" />
                  )}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* Bottom Controls */}
        <div className="p-4 space-y-2.5">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-full h-11 px-3.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] flex items-center gap-2.5 transition cursor-pointer"
          >
            <Sun className="h-4 w-4 hidden dark:block" />
            <Moon className="h-4 w-4 block dark:hidden" />
            <span className="hidden dark:inline">Tema claro</span>
            <span className="inline dark:hidden">Tema escuro</span>
          </button>

          <button
            type="button"
            onClick={() => setQuickOpen(true)}
            className="w-full h-12 rounded-xl fin-btn-mint text-sm flex items-center justify-center gap-2 cursor-pointer shadow-sm"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
            <span>Registro rápido</span>
          </button>
        </div>
      </aside>

      {/* Mobile Topbar com safe-area iOS */}
      <header className="lg:hidden sticky top-0 z-30 pt-safe border-b border-[var(--border-subtle)] bg-[var(--bg-app)]/92 backdrop-blur-md">
        <div className="h-14 px-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <BrandLogo size="sm" />
            <span className="text-[15px] font-bold tracking-tight">FinOps Pessoal</span>
          </div>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label="Alternar tema"
            className="h-10 w-10 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-center justify-center text-[var(--text-secondary)]"
          >
            <Sun className="h-4 w-4 hidden dark:block" />
            <Moon className="h-4 w-4 block dark:hidden" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 lg:pl-[240px] pb-28 lg:pb-10">
        {/* Desktop Breadcrumb Top Bar */}
        <div className="hidden lg:flex items-center justify-between max-w-[1220px] mx-auto px-8 pt-5 pb-2">
          <div className="text-[11px] font-semibold tracking-[0.08em] uppercase text-[var(--text-muted)]">
            ESPAÇO PESSOAL <span className="mx-1.5 opacity-50">/</span>{" "}
            <span className="text-[var(--text-secondary)]">{currentNav.crumb}</span>
          </div>
          {refDateLabel && (
            <div className="px-3.5 py-1.5 rounded-xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)] text-xs font-medium text-[var(--text-secondary)] tabular-nums">
              Data-base · <strong className="text-[var(--text-primary)]">{refDateLabel}</strong>
            </div>
          )}
        </div>

        <div className="max-w-[1220px] mx-auto px-4 sm:px-6 lg:px-8 py-4 lg:py-3">
          {children}
        </div>
      </main>

      {/* Mobile Floating Action Button (FAB +) */}
      <button
        type="button"
        onClick={() => setQuickOpen(true)}
        aria-label="Registro Rápido Mobile"
        style={{ bottom: "calc(78px + env(safe-area-inset-bottom, 0px))" }}
        className="lg:hidden fixed right-4 z-40 h-14 w-14 rounded-2xl fin-btn-mint shadow-xl shadow-black/30 flex items-center justify-center"
      >
        <Plus className="h-6 w-6 stroke-[2.4]" />
      </button>

      {/* Mobile Bottom Navigation (5 itens + safe-area iOS) */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 pb-safe border-t border-[var(--border-subtle)] bg-[var(--bg-sidebar)]/95 backdrop-blur-md">
        <div className="h-[66px] px-2 grid grid-cols-5 items-center gap-1">
          {NAV_ITEMS.map((item) => {
            const active = pathname === item.href;
            const Icon = item.icon;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex flex-col items-center justify-center gap-1 h-12 rounded-xl text-[11px] font-medium transition ${
                  active
                    ? "bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold"
                    : "text-[var(--text-muted)]"
                }`}
              >
                <Icon
                  className={`h-[19px] w-[19px] ${
                    active ? "text-emerald-500 dark:text-emerald-400 stroke-[2.2]" : ""
                  }`}
                />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </div>
      </nav>

      <QuickEntryModal open={quickOpen} onClose={() => setQuickOpen(false)} />
    </div>
  );
}
