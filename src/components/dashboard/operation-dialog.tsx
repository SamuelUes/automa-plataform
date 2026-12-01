"use client";

import * as DialogPrimitive from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/utils";

export function OperationDialog({ open, onOpenChange, children }: { open: boolean; onOpenChange: (open: boolean) => void; children: ReactNode }) {
  return <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>{children}</DialogPrimitive.Root>;
}

export const OperationDialogTrigger = DialogPrimitive.Trigger;

export function OperationDialogContent({ className, sheetOnMobile = false, bodyScroll = false, children, ...props }: ComponentProps<typeof DialogPrimitive.Content> & { sheetOnMobile?: boolean; bodyScroll?: boolean }) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-black/35 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0" />
      <DialogPrimitive.Content className={cn(
        "fixed left-1/2 top-1/2 z-50 max-h-[min(80dvh,560px)] w-[calc(100%-1.5rem)] max-w-2xl -translate-x-1/2 -translate-y-1/2 gap-3 rounded-lg border bg-background text-foreground p-4 shadow-[0_28px_70px_-12px_rgb(0_0_0/0.35),0_4px_14px_rgb(0_0_0/0.14)] sm:p-5 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95",
        bodyScroll ? "flex flex-col overflow-hidden" : "grid overflow-x-hidden overflow-y-auto",
        sheetOnMobile && "max-sm:left-2.5 max-sm:right-2.5 max-sm:top-auto max-sm:bottom-[max(0.625rem,env(safe-area-inset-bottom))] max-sm:w-auto max-sm:translate-x-0 max-sm:translate-y-0 max-sm:rounded-2xl max-sm:max-h-[84dvh] max-sm:shadow-[0_-12px_48px_-12px_rgb(0_0_0/0.35),0_4px_14px_rgb(0_0_0/0.16)] max-sm:data-[state=open]:slide-in-from-bottom-8 max-sm:data-[state=closed]:slide-out-to-bottom-8",
        className,
      )} {...props}>
        {sheetOnMobile && <span className="mx-auto -mb-1 hidden h-1 w-9 shrink-0 rounded-full bg-border max-sm:block" aria-hidden="true" />}
        {children}
        <DialogPrimitive.Close className="absolute right-4 top-4 rounded-sm opacity-70 transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-ring" aria-label="Cerrar">
          <X />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export const OperationDialogHeader = ({ className, ...props }: ComponentProps<"div">) => 
<div className={cn("flex flex-none flex-col gap-1.5", className)} {...props} />;

/* región scrollable interna: usar con OperationDialogContent bodyScroll */
export const OperationDialogBody = ({ className, ...props }: ComponentProps<"div">) =>
<div className={cn("min-h-0 min-w-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain scrollbar-thin", className)} {...props} />;

export const OperationDialogTitle = ({ className, ...props }: ComponentProps<"h2">) => 
<h2 className={cn("text-lg font-semibold", className)} {...props} />;

export const OperationDialogDescription = DialogPrimitive.Description;

export const OperationDialogFooter = ({ className, ...props }: ComponentProps<"div">) => 
<div className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)} {...props} />;
