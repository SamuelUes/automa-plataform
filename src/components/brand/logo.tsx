import { cn } from "@/lib/utils";
import Image from "next/image";

/**
 * Isotipo oficial de MANISA.
 */
export function Logo({ className }: { className?: string }) {
  return (
    <Image
      src="/manisa-icon.png"
      alt="MANISA"
      width={152}
      height={152}
      className={cn("h-full w-full object-contain", className)}
    />
  );
}
