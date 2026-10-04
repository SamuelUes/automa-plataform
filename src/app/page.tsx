import Link from "next/link";
import { Logo } from "@/components/brand/logo";

export default function Home() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-5 lg:px-10">
          <Link href="/" className="flex items-center gap-3" aria-label="Automa-Platform, inicio">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary text-primary-foreground">
              <Logo className="h-5 w-5" />
            </span>
            <span className="font-semibold tracking-tight">Automa-Platform</span>
          </Link>
          <nav aria-label="Navegación principal" className="flex items-center gap-4 text-sm">
            <Link href="/privacy" className="text-muted-foreground hover:text-foreground">Privacidad</Link>
            <Link href="/terms" className="hidden text-muted-foreground hover:text-foreground sm:inline">Condiciones</Link>
            <Link href="/login" className="rounded-md bg-primary px-4 py-2 font-medium text-primary-foreground hover:opacity-90">Iniciar sesión</Link>
          </nav>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 py-20 sm:py-28 lg:px-10">
        <p className="font-mono text-xs uppercase tracking-[.18em] text-muted-foreground">Operaciones empresariales · ImpulsaTEC</p>
        <h1 className="mt-6 max-w-3xl text-4xl font-semibold tracking-[-.045em] sm:text-6xl">
          Correos, casos y seguimientos en un solo espacio de trabajo.
        </h1>
        <p className="mt-6 max-w-2xl text-lg leading-8 text-muted-foreground">
          Automa-Platform ayuda a los equipos a coordinar bandejas de correo, calendarios, casos y automatizaciones. Las funciones asistidas por inteligencia artificial generan análisis y borradores para que las personas los revisen.
        </p>
        <Link href="/login" className="mt-8 inline-flex rounded-md bg-primary px-5 py-3 text-sm font-medium text-primary-foreground hover:opacity-90">
          Acceder a Automa-Platform
        </Link>
      </section>

      <section className="border-y border-border/70 bg-muted/20">
        <div className="mx-auto grid max-w-6xl gap-10 px-6 py-12 sm:grid-cols-3 lg:px-10">
          <div>
            <h2 className="font-semibold">Gestión de correo</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Conecta buzones autorizados para consultar mensajes, vincularlos con casos y preparar comunicaciones.</p>
          </div>
          <div>
            <h2 className="font-semibold">Calendarios y operaciones</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Coordina eventos, casos, seguimientos, aprobaciones y tareas dentro de cada organización.</p>
          </div>
          <div>
            <h2 className="font-semibold">Asistencia y automatización</h2>
            <p className="mt-2 text-sm leading-6 text-muted-foreground">Usa análisis, resúmenes y borradores asistidos por IA, con controles de revisión y aprobación según la acción.</p>
          </div>
        </div>
      </section>

      <footer className="mx-auto flex max-w-6xl flex-col gap-3 px-6 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between lg:px-10">
        <p>Automa-Platform es operada por ImpulsaTEC.</p>
        <div className="flex gap-4">
          <Link href="/privacy" className="hover:text-foreground">Política de privacidad</Link>
          <Link href="/terms" className="hover:text-foreground">Condiciones de servicio</Link>
        </div>
      </footer>
    </main>
  );
}
