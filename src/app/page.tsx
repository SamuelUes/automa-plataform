import Link from "next/link";
import Image from "next/image";
import { ArrowRight, Mail, MapPin, Phone, Printer } from "lucide-react";

const featureCards = [
  {
    title: "Gestión de correo",
    description: "Conecta buzones autorizados para consultar mensajes, vincularlos con casos y preparar comunicaciones.",
    image: "/images/manisa/sistemas-de-almacenamiento-raks-nicaragua.jpg",
    imageAlt: "Sistemas de almacenaje MANISA",
  },
  {
    title: "Casos y seguimientos",
    description: "Coordina casos, seguimientos, aprobaciones y tareas dentro de cada organización.",
    image: "/images/manisa/montacargas-manisa.jpg",
    imageAlt: "Montacargas MANISA",
  },
  {
    title: "Asistencia y automatización",
    description: "Análisis, resúmenes y borradores asistidos por IA, con controles de revisión y aprobación.",
    image: "/images/manisa/baterias-manisa2.jpg",
    imageAlt: "Soluciones de energía MANISA",
  },
];

export default function Home() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="bg-[#1f1f1f] text-white/75">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-1 px-6 py-2 font-mono text-[11px] lg:px-10">
          <span className="flex items-center gap-1.5"><Phone className="h-3 w-3 text-primary" /> +505 7825-5836</span>
          <span className="hidden items-center gap-1.5 sm:flex"><Printer className="h-3 w-3 text-primary" /> +505 2266-8127</span>
          <span className="hidden items-center gap-1.5 md:flex"><Mail className="h-3 w-3 text-primary" /> servicioalcliente@manisa.cc</span>
          <nav aria-label="Enlaces secundarios" className="ml-auto flex items-center gap-4">
            <Link href="/privacy" className="transition-colors hover:text-white">Privacidad</Link>
            <Link href="/terms" className="transition-colors hover:text-white">Condiciones</Link>
          </nav>
        </div>
      </div>

      <header className="border-b border-white/10 bg-[#242424] text-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-6 px-6 py-4 lg:px-10">
          <Link href="/" aria-label="MANISA, inicio">
            <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-12 w-auto object-contain" priority />
          </Link>
          <nav aria-label="Navegación principal" className="flex items-center gap-6 text-[13px] font-semibold uppercase tracking-wider">
            <Link href="/login" className="hidden text-white/75 transition-colors hover:text-primary sm:inline">Iniciar sesión</Link>
            <Link href="/login" className="rounded-sm bg-primary px-5 py-2.5 text-primary-foreground shadow-sm transition-colors hover:bg-primary/90">
              Acceder
            </Link>
          </nav>
        </div>
      </header>

      <section className="relative flex min-h-[70vh] items-center overflow-hidden bg-[#1f1f1f] text-white">
        <Image
          src="/images/manisa/montacargas-manisa.jpg"
          alt="Montacargas MANISA"
          fill
          priority
          sizes="100vw"
          className="object-cover opacity-45"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-r from-[#1f1f1f]/95 via-[#1f1f1f]/70 to-[#1f1f1f]/30" />
        <div className="relative mx-auto w-full max-w-6xl px-6 py-24 lg:px-10">
          <p className="font-mono text-xs uppercase tracking-[.2em] text-primary">Centro de control · MANISA</p>
          <h1 className="mt-5 max-w-3xl text-4xl font-bold uppercase leading-[1.08] tracking-tight sm:text-6xl">
            Correos, casos y seguimientos en un solo espacio de trabajo.
          </h1>
          <p className="mt-6 max-w-2xl text-base leading-7 text-white/70 sm:text-lg">
            PulsoAI ayuda a los equipos a coordinar bandejas de correo, calendarios, casos y automatizaciones con asistencia de inteligencia artificial y controles de revisión.
          </p>
          <Link href="/login" className="mt-9 inline-flex items-center gap-2 rounded-sm bg-primary px-7 py-3.5 text-[13px] font-semibold uppercase tracking-wider text-primary-foreground shadow-sm transition-colors hover:bg-primary/90">
            Acceder a la plataforma <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <section className="border-b border-border/70">
        <div className="mx-auto max-w-6xl px-6 py-16 lg:px-10">
          <p className="font-mono text-xs uppercase tracking-[.2em] text-primary">Por qué elegirnos</p>
          <p className="mt-4 max-w-3xl text-lg leading-8 text-muted-foreground">
            Un centro de control ejecutivo que convierte cada correo, decisión y seguimiento en operaciones claras, respaldado por flujos de aprobación y automatizaciones auditables.
          </p>
        </div>
      </section>

      <section className="mx-auto max-w-6xl px-6 py-14 lg:px-10">
        <div className="grid gap-8 sm:grid-cols-3">
          {featureCards.map((card) => (
            <div key={card.title} className="group border border-border bg-card shadow-sm">
              <div className="relative aspect-[16/9] overflow-hidden">
                <Image src={card.image} alt={card.imageAlt} fill sizes="(min-width: 640px) 33vw, 100vw" className="object-cover transition-transform duration-300 group-hover:scale-105" />
              </div>
              <div className="p-6">
                <h2 className="text-sm font-semibold uppercase tracking-wider">{card.title}</h2>
                <p className="mt-3 text-sm leading-6 text-muted-foreground">{card.description}</p>
                <Link href="/login" className="mt-5 inline-flex items-center gap-1.5 text-[13px] font-semibold uppercase tracking-wider text-primary transition-colors hover:text-primary/80">
                  Ver más <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="relative overflow-hidden bg-[#1f1f1f] text-white">
        <Image
          src="/images/manisa/parallax.jpg"
          alt="Operación logística MANISA"
          fill
          sizes="100vw"
          className="object-cover opacity-30"
        />
        <div aria-hidden="true" className="absolute inset-0 bg-[#1f1f1f]/60" />
        <div className="relative mx-auto max-w-6xl px-6 py-20 text-center lg:px-10">
          <h2 className="text-2xl font-bold uppercase tracking-tight sm:text-3xl">Descubra lo que podemos hacer por usted</h2>
          <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-white/70">
            Soluciones integrales para el equipamiento y la operación de su negocio.
          </p>
          <Link href="/login" className="mt-8 inline-flex items-center gap-2 rounded-sm bg-primary px-7 py-3.5 text-[13px] font-semibold uppercase tracking-wider text-primary-foreground shadow-sm transition-colors hover:bg-primary/90">
            Ver la plataforma <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </section>

      <footer className="bg-[#1f1f1f] text-white">
        <div className="mx-auto grid max-w-6xl gap-10 border-t border-white/10 px-6 py-14 sm:grid-cols-2 lg:grid-cols-4 lg:px-10">
          <div className="sm:col-span-2">
            <Image src="/manisa-logo.png" alt="MANISA" width={76} height={88} className="h-14 w-auto object-contain" />
            <p className="mt-5 max-w-sm text-sm leading-6 text-white/65">
              Nuestra misión es ofrecer de manera profesional una solución integral y óptima a las necesidades logísticas de nuestros clientes.
            </p>
          </div>
          <div>
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-primary">Nuestra ubicación</h3>
            <p className="mt-4 flex items-start gap-2 text-sm leading-6 text-white/65">
              <MapPin className="mt-1 h-4 w-4 shrink-0 text-white/40" />
              Plaza España, de la universidad American College 1C al Oeste, 1C al Norte, Managua, Nicaragua
            </p>
          </div>
          <div>
            <h3 className="text-[13px] font-semibold uppercase tracking-wider text-primary">Contacto</h3>
            <ul className="mt-4 space-y-2 text-sm text-white/65">
              <li className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-white/40" /> (505) 2266-8127 al 29</li>
              <li className="flex items-center gap-2"><Phone className="h-3.5 w-3.5 text-white/40" /> (505) 7825-5836</li>
              <li className="flex items-center gap-2"><Mail className="h-3.5 w-3.5 text-white/40" /> servicioalcliente@manisa.cc</li>
              <li className="pt-1 text-white/45">Lun – Sáb: 8:00 – 17:00</li>
            </ul>
          </div>
        </div>
        <div className="border-t border-white/10">
          <div className="mx-auto flex max-w-6xl flex-col gap-2 px-6 py-5 text-[11px] text-white/45 sm:flex-row sm:items-center sm:justify-between lg:px-10">
            <p>PulsoAI · Operado por ImpulsaTEC · Copyright © MANISA</p>
            <nav className="flex gap-4">
              <Link href="/privacy" className="transition-colors hover:text-white">Política de privacidad</Link>
              <Link href="/terms" className="transition-colors hover:text-white">Condiciones de servicio</Link>
            </nav>
          </div>
        </div>
      </footer>
    </main>
  );
}
