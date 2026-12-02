import Link from "next/link";
import { ArrowLeft, ArrowUpRight, FileText, ShieldCheck } from "lucide-react";
import { Logo } from "@/components/brand/logo";

type LegalSection = {
  id: string;
  title: string;
  content: React.ReactNode;
};

type LegalPageProps = {
  eyebrow: string;
  title: string;
  intro: string;
  effectiveDate: string;
  sections: LegalSection[];
  otherDocument: {
    href: string;
    label: string;
  };
};

export function LegalPage({ eyebrow, title, intro, effectiveDate, sections, otherDocument }: LegalPageProps) {
  return (
    <main className="min-h-screen bg-background">
      <header className="border-b border-border/70 bg-background/90 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-5 lg:px-10">
          <Link href="/login" className="flex items-center gap-3" aria-label="Volver a iniciar sesión">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg border border-border bg-white">
              <Logo className="h-5 w-5" />
            </span>
            <span className="text-sm font-semibold tracking-tight">
              Pulso <span className="font-normal text-muted-foreground">· ImpulsaTEC</span>
            </span>
          </Link>
          <Link href="/login" className="inline-flex items-center gap-2 text-xs text-muted-foreground transition-colors hover:text-foreground">
            <ArrowLeft className="h-3.5 w-3.5" />
            Volver
          </Link>
        </div>
      </header>

      <div className="mx-auto grid max-w-6xl gap-12 px-6 py-12 sm:py-16 lg:grid-cols-[220px_minmax(0,720px)] lg:gap-20 lg:px-10 lg:py-20">
        <aside className="hidden lg:block">
          <div className="sticky top-8">
            <p className="mb-4 font-mono text-[10px] uppercase tracking-[.18em] text-muted-foreground">En esta página</p>
            <nav aria-label="Secciones del documento" className="space-y-1 border-l border-border pl-4">
              {sections.map((section) => (
                <a key={section.id} href={`#${section.id}`} className="block py-1.5 text-xs leading-relaxed text-muted-foreground transition-colors hover:text-foreground">
                  {section.title}
                </a>
              ))}
            </nav>
            <Link href={otherDocument.href} className="mt-8 inline-flex items-center gap-1.5 text-xs font-medium text-foreground hover:underline">
              {otherDocument.label}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </aside>

        <article className="min-w-0">
          <div className="mb-12 border-b border-border pb-10">
            <div className="mb-6 flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground">
              {eyebrow === "Privacidad" ? <ShieldCheck className="h-5 w-5" /> : <FileText className="h-5 w-5" />}
            </div>
            <p className="mb-4 font-mono text-[11px] uppercase tracking-[.2em] text-muted-foreground">{eyebrow} · ImpulsaTEC</p>
            <h1 className="max-w-3xl text-4xl font-semibold tracking-[-.045em] text-foreground sm:text-5xl">{title}</h1>
            <p className="mt-6 max-w-2xl text-justify text-base leading-8 text-muted-foreground">{intro}</p>
            <p className="mt-6 font-mono text-[10px] uppercase tracking-[.14em] text-muted-foreground/80">Última actualización: {effectiveDate}</p>
          </div>

          <div className="space-y-12 text-[15px] leading-8 text-muted-foreground [&_a]:font-medium [&_a]:text-foreground [&_a]:underline [&_a]:underline-offset-4 [&_h2]:mb-4 [&_h2]:text-xl [&_h2]:font-semibold [&_h2]:leading-tight [&_h2]:tracking-[-.02em] [&_h2]:text-foreground [&_h3]:mb-2 [&_h3]:mt-6 [&_h3]:text-sm [&_h3]:font-semibold [&_h3]:text-foreground [&_li]:pl-2 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-6 [&_p]:mb-4 [&_p:last-child]:mb-0 [&_strong]:font-medium [&_strong]:text-foreground [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-6">
            {sections.map((section) => (
              <section key={section.id} id={section.id} className="scroll-mt-8 [&_li]:text-justify [&_p]:text-justify">
                <h2>{section.title}</h2>
                {section.content}
              </section>
            ))}
          </div>

          <div className="mt-16 border-t border-border pt-8 lg:hidden">
            <Link href={otherDocument.href} className="inline-flex items-center gap-1.5 text-sm font-medium text-foreground hover:underline">
              {otherDocument.label}
              <ArrowUpRight className="h-4 w-4" />
            </Link>
          </div>
        </article>
      </div>

      <footer className="border-t border-border/70">
        <div className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between lg:px-10">
          <p>© {new Date().getFullYear()} ImpulsaTEC. Todos los derechos reservados.</p>
          <div className="flex gap-4">
            <Link href="/privacy" className="hover:text-foreground">Privacidad</Link>
            <Link href="/terms" className="hover:text-foreground">Condiciones de servicio</Link>
          </div>
        </div>
      </footer>
    </main>
  );
}
