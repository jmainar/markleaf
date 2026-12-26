import { useEffect } from "react";
import { t } from "./i18n";

function LeafMark() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      className="h-5 w-5 text-[var(--color-accent)]"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d="M5 19C5 11 9.5 6.5 19 5c0 9.5-4.5 14-12.5 14H5Z" />
      <path d="M5 19c2.8-3.8 6.2-6.8 10.5-9" />
    </svg>
  );
}

/**
 * Shell minimalista de la Fase 1: cabecera, mensaje de bienvenida y pie.
 * El editor CodeMirror, la barra lateral y los ajustes llegan en fases posteriores.
 */
export default function App() {
  useEffect(() => {
    document.title = t("app.title");
  }, []);

  return (
    <div className="flex min-h-screen flex-col bg-[var(--color-bg)] font-sans text-[var(--color-text)]">
      <header className="flex items-center justify-between gap-4 border-b border-[var(--color-border)] px-6 py-4">
        <div className="flex items-center gap-2.5">
          <LeafMark />
          <h1 className="text-base font-semibold tracking-tight">{t("app.name")}</h1>
        </div>
        <span className="rounded-full border border-[var(--color-border)] bg-[var(--color-surface)] px-2.5 py-1 text-xs text-[var(--color-text-muted)]">
          {t("shell.phaseBadge")}
        </span>
      </header>

      <main className="flex flex-1 items-center justify-center px-6 py-12">
        <section className="w-full max-w-2xl">
          <p className="mb-3 text-xs font-medium uppercase tracking-[0.18em] text-[var(--color-accent)]">
            {t("app.tagline")}
          </p>
          <h2 className="font-serif text-3xl leading-tight text-balance sm:text-4xl">
            {t("shell.headline")}
          </h2>
          <p className="mt-4 max-w-xl text-base leading-relaxed text-[var(--color-text-muted)]">
            {t("shell.description")}
          </p>
          <p className="mt-6 max-w-xl rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] px-4 py-3 text-sm leading-relaxed text-[var(--color-text-muted)]">
            {t("shell.upcoming")}
          </p>
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--color-border)] px-6 py-3 text-xs text-[var(--color-text-muted)]">
        <span>{t("shell.footer")}</span>
        <span>{t("shell.language")}</span>
      </footer>
    </div>
  );
}
