"use client";

import { useState, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Lock, Eye, EyeOff, AlertTriangle } from "lucide-react";
import { BrandLogo } from "@/components/brand-logo";

function LoginFormInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next") || "/";

  const [pin, setPin] = useState("");
  const [showPin, setShowPin] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!pin.trim()) {
      setError("Informe seu PIN ou senha.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const resp = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      });
      const json = await resp.json();
      if (!resp.ok) {
        throw new Error(json.error || "PIN incorreto");
      }
      router.replace(nextPath.startsWith("/") ? nextPath : "/");
      router.refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao autenticar");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-app)] pt-safe pb-safe">
      <div className="w-full max-w-[380px] fin-card p-6 sm:p-7 space-y-6 shadow-xl">
        <div className="flex flex-col items-center text-center space-y-2.5">
          <BrandLogo size="lg" />
          <div>
            <p className="text-[10px] font-bold tracking-[0.09em] uppercase text-emerald-600 dark:text-emerald-400">
              ACESSO PROTEGIDO
            </p>
            <h1 className="text-2xl font-bold tracking-tight mt-0.5">FinOps Pessoal</h1>
            <p className="text-xs text-[var(--text-secondary)] mt-1">
              Digite seu PIN para desbloquear o painel financeiro.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="pin-input"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              PIN ou senha de acesso
            </label>
            <div className="relative">
              <Lock className="h-4 w-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                id="pin-input"
                type={showPin ? "text" : "password"}
                inputMode="numeric"
                autoComplete="current-password"
                autoFocus
                placeholder="••••••"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                className="w-full h-12 rounded-xl fin-subtle pl-10 pr-11 text-base font-semibold tracking-widest focus:outline-none focus:ring-2 focus:ring-emerald-400/50"
              />
              <button
                type="button"
                onClick={() => setShowPin((v) => !v)}
                aria-label="Mostrar ou ocultar PIN"
                className="absolute right-2 top-1/2 -translate-y-1/2 h-9 w-9 rounded-lg flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
              >
                {showPin ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>

          {error && (
            <div className="rounded-xl fin-tint-rose px-3.5 py-2.5 text-xs text-rose-700 dark:text-rose-300 flex items-center gap-2 font-medium">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full h-12 rounded-xl fin-btn-mint text-sm cursor-pointer disabled:opacity-60"
          >
            {submitting ? "Verificando..." : "Desbloquear"}
          </button>
        </form>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[var(--bg-app)]" />}>
      <LoginFormInner />
    </Suspense>
  );
}
