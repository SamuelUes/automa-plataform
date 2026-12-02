import { Building2 } from "lucide-react";
import { SignOutButton } from "@/components/auth/sign-out-button";

export default function PendingOrganizationPage() {
  return (
    <main className="min-h-screen bg-background flex items-center justify-center px-6">
      <div className="max-w-md text-center">
        <div className="mx-auto h-12 w-12 rounded-xl bg-muted flex items-center justify-center">
          <Building2 className="h-6 w-6 text-muted-foreground" />
        </div>
        <h1 className="text-2xl font-semibold tracking-tight mt-5">Cuenta pendiente de configuración</h1>
        <p className="text-sm text-muted-foreground leading-relaxed mt-3">
          Tu cuenta aún no tiene una membresía activa en una organización. Contacta a un administrador para solicitar acceso.
        </p>
        <div className="mt-6">
          <SignOutButton />
        </div>
      </div>
    </main>
  );
}
