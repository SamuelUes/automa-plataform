"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronUp, Lock, Mic, Square, X } from "lucide-react";
import { Button } from "@/components/ui/button";

type SpeechRecognitionResultItem = { transcript: string };
type SpeechRecognitionResult = ArrayLike<SpeechRecognitionResultItem> & { isFinal: boolean };
type SpeechRecognitionEvent = { resultIndex: number; results: ArrayLike<SpeechRecognitionResult> };
type SpeechRecognitionErrorEvent = { error?: string };
type SpeechRecognitionInstance = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
};
type SpeechRecognitionWindow = Window & {
  SpeechRecognition?: new () => SpeechRecognitionInstance;
  webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
};

const LOCK_THRESHOLD_PX = 60;
const CANCEL_THRESHOLD_PX = 80;
const TAP_TO_LOCK_MS = 350;

type DictationButtonProps = {
  className?: string;
  onText: (text: string) => void;
  onActiveChange: (active: boolean) => void;
  onError: (message: string) => void;
};

function formatElapsed(seconds: number) {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${secs.toString().padStart(2, "0")}`;
}

export function DictationButton({ className, onText, onActiveChange, onError }: DictationButtonProps) {
  const [phase, setPhase] = useState<"idle" | "held" | "locked">("idle");
  const [cancelling, setCancelling] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [lockProgress, setLockProgress] = useState(0);

  const phaseRef = useRef(phase);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const sessionActiveRef = useRef(false);
  const finalSegmentsRef = useRef<string[]>([]);
  const pressStartRef = useRef<{ x: number; y: number; at: number } | null>(null);
  const stopArmedRef = useRef(false);
  const cancellingRef = useRef(false);
  const startedAtRef = useRef(0);
  const discardRef = useRef(false);
  const gotResultRef = useRef(false);
  const failedRestartsRef = useRef(0);
  const networkErrorsRef = useRef(0);

  const onTextRef = useRef(onText);
  const onErrorRef = useRef(onError);
  const onActiveChangeRef = useRef(onActiveChange);

  useEffect(() => {
    phaseRef.current = phase;
    cancellingRef.current = cancelling;
    onTextRef.current = onText;
    onErrorRef.current = onError;
    onActiveChangeRef.current = onActiveChange;
  }, [phase, cancelling, onText, onError, onActiveChange]);

  function emitText(interim = "") {
    const joined = [...finalSegmentsRef.current, interim].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
    onTextRef.current(joined);
  }

  function spawnRecognition() {
    const browser = window as SpeechRecognitionWindow;
    const Recognition = browser.SpeechRecognition || browser.webkitSpeechRecognition;
    if (!Recognition) return;
    const recognition = new Recognition();
    recognition.lang = "es";
    recognition.continuous = true;
    recognition.interimResults = true;
    startedAtRef.current = Date.now();
    gotResultRef.current = false;
    recognition.onresult = (event) => {
      if (discardRef.current) return;
      gotResultRef.current = true;
      let interim = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        const transcript = result[0]?.transcript?.trim();
        if (!transcript) continue;
        if (result.isFinal) finalSegmentsRef.current.push(transcript);
        else interim = `${interim} ${transcript}`.trim();
      }
      emitText(interim);
    };
    recognition.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "audio-capture") {
        sessionActiveRef.current = false;
        onErrorRef.current("Sin acceso al micrófono. Si el sitio ya tiene permiso, revisa Ajustes del Sistema de macOS → Privacidad y seguridad → Micrófono y activa tu navegador.");
      } else if (event.error === "service-not-allowed" || event.error === "language-not-supported") {
        sessionActiveRef.current = false;
        onErrorRef.current("Este navegador no tiene disponible el servicio de reconocimiento de voz (ocurre en Brave y algunos Chromium). Prueba en Chrome o Edge.");
      } else if (event.error === "network") {
        networkErrorsRef.current += 1;
        if (networkErrorsRef.current >= 2) {
          sessionActiveRef.current = false;
          onErrorRef.current("El reconocimiento de voz necesita conexión con los servidores de voz del navegador. Revisa tu red, VPN o firewall.");
        }
      }
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      if (sessionActiveRef.current) {
        const lifespan = Date.now() - startedAtRef.current;
        if (lifespan < 1500 && !gotResultRef.current) {
          failedRestartsRef.current += 1;
        } else {
          failedRestartsRef.current = 0;
        }
        if (failedRestartsRef.current >= 3) {
          sessionActiveRef.current = false;
          resetUi();
          onErrorRef.current("El dictado se interrumpió. Revisa tu conexión e inténtalo de nuevo.");
          return;
        }
        spawnRecognition();
      } else {
        resetUi();
      }
    };
    recognitionRef.current = recognition;
    try {
      recognition.start();
    } catch {
      recognitionRef.current = null;
      sessionActiveRef.current = false;
      resetUi();
      onErrorRef.current("No se pudo iniciar el dictado.");
    }
  }

  function resetUi() {
    setPhase("idle");
    setCancelling(false);
    setLockProgress(0);
    onActiveChangeRef.current(false);
  }

  async function ensureMicPermission(): Promise<{ status: "granted" | "denied" | "unavailable"; errorName?: string }> {
    if (!navigator.mediaDevices?.getUserMedia) return { status: "unavailable" };
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      stream.getTracks().forEach((track) => track.stop());
      return { status: "granted" };
    } catch (error) {
      return { status: "denied", errorName: error instanceof DOMException ? error.name : undefined };
    }
  }

  function beginSession() {
    finalSegmentsRef.current = [];
    failedRestartsRef.current = 0;
    networkErrorsRef.current = 0;
    discardRef.current = false;
    sessionActiveRef.current = true;
    setElapsed(0);
    setPhase("held");
    setCancelling(false);
    setLockProgress(0);
    onActiveChangeRef.current(true);
    void (async () => {
      const permission = await ensureMicPermission();
      if (!sessionActiveRef.current) return;
      if (permission.status === "denied") {
        sessionActiveRef.current = false;
        resetUi();
        if (permission.errorName === "NotFoundError" || permission.errorName === "DevicesNotFoundError") {
          onErrorRef.current("No se encontró ningún micrófono en este equipo.");
        } else if (permission.errorName === "NotReadableError" || permission.errorName === "TrackStartError") {
          onErrorRef.current("El micrófono no está disponible: macOS lo está bloqueando u otra app lo está usando. Revisa Ajustes del Sistema → Privacidad y seguridad → Micrófono y activa tu navegador.");
        } else {
          onErrorRef.current(`Sin acceso al micrófono (${permission.errorName ?? "desconocido"}). Si el sitio ya tiene permiso, revisa Ajustes del Sistema de macOS → Privacidad y seguridad → Micrófono y activa tu navegador.`);
        }
        return;
      }
      spawnRecognition();
    })();
  }

  function endSession(cancel: boolean) {
    if (phaseRef.current === "idle" && !sessionActiveRef.current) return;
    sessionActiveRef.current = false;
    if (cancel) {
      discardRef.current = true;
      onTextRef.current("");
    }
    recognitionRef.current?.stop();
    resetUi();
  }

  useEffect(() => {
    if (phase === "idle") return;
    const startedAt = Date.now() - elapsed * 1000;
    const interval = window.setInterval(() => setElapsed(Math.floor((Date.now() - startedAt) / 1000)), 500);
    return () => window.clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  useEffect(() => {
    return () => {
      sessionActiveRef.current = false;
      recognitionRef.current?.stop();
    };
  }, []);

  function handlePointerDown(event: React.PointerEvent<HTMLButtonElement>) {
    if (phaseRef.current !== "idle") {
      // cualquier nueva presión durante una sesión activa arma el stop al soltar
      stopArmedRef.current = true;
      return;
    }
    stopArmedRef.current = false;
    event.preventDefault();
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // algunos navegadores no permiten captura en todos los contextos
    }
    pressStartRef.current = { x: event.clientX, y: event.clientY, at: Date.now() };
    beginSession();
  }

  function handlePointerMove(event: React.PointerEvent<HTMLButtonElement>) {
    if (phaseRef.current !== "held" || !pressStartRef.current) return;
    const dy = pressStartRef.current.y - event.clientY;
    const dx = pressStartRef.current.x - event.clientX;
    setLockProgress(Math.min(1, Math.max(0, dy / LOCK_THRESHOLD_PX)));
    const isCancelling = dx > CANCEL_THRESHOLD_PX;
    setCancelling(isCancelling);
    if (!isCancelling && dy > LOCK_THRESHOLD_PX) {
      pressStartRef.current = null;
      setPhase("locked");
      setCancelling(false);
      setLockProgress(0);
    }
  }

  function handlePointerUp() {
    if (stopArmedRef.current) {
      stopArmedRef.current = false;
      pressStartRef.current = null;
      endSession(false);
      return;
    }
    if (phaseRef.current !== "held") return;
    const press = pressStartRef.current;
    pressStartRef.current = null;
    if (cancellingRef.current) {
      endSession(true);
      return;
    }
    if (press && Date.now() - press.at < TAP_TO_LOCK_MS) {
      // tap corto: se comporta como toggle y queda bloqueado
      setPhase("locked");
      return;
    }
    endSession(false);
  }

  function handlePointerCancel() {
    if (stopArmedRef.current) {
      stopArmedRef.current = false;
      pressStartRef.current = null;
      return;
    }
    if (phaseRef.current !== "held") return;
    pressStartRef.current = null;
    endSession(true);
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.repeat || (event.key !== "Enter" && event.key !== " ")) return;
    event.preventDefault();
    if (phaseRef.current === "idle") {
      beginSession();
      setPhase("locked");
    } else {
      endSession(false);
    }
  }

  const active = phase !== "idle";

  return (
    <span className="relative inline-flex shrink-0">
      {active && (
        <span className="pointer-events-none absolute bottom-full left-1/2 z-20 mb-2 flex -translate-x-1/2 flex-col items-center gap-1 whitespace-nowrap">
          {phase === "held" && !cancelling && (
            <>
              <span className={`flex h-8 w-6 items-center justify-center rounded-full border transition-colors ${lockProgress >= 1 ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground"}`}>
                <Lock className="h-3.5 w-3.5" />
              </span>
              <ChevronUp className="h-3 w-3 text-muted-foreground" style={{ opacity: 0.4 + lockProgress * 0.6 }} />
            </>
          )}
          {phase === "held" && cancelling && (
            <span className="flex items-center gap-1 rounded-full bg-destructive px-2.5 py-1 text-[11px] font-medium text-destructive-foreground shadow-sm">
              <X className="h-3 w-3" />
              Suelta para cancelar
            </span>
          )}
          {phase === "locked" && (
            <span className="flex items-center gap-1.5 rounded-full bg-destructive px-2.5 py-1 text-[11px] font-medium tabular-nums text-destructive-foreground shadow-sm">
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-current" />
              {formatElapsed(elapsed)}
            </span>
          )}
        </span>
      )}
      <Button
        type="button"
        size="icon"
        className={`touch-none select-none ${className ?? ""} ${active ? "bg-destructive text-destructive-foreground animate-pulse hover:bg-destructive" : ""}`}
        aria-label={phase === "locked" ? "Detener dictado" : active ? "Dictando…" : "Dictar mensaje"}
        aria-pressed={active}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerCancel}
        onKeyDown={handleKeyDown}
        onContextMenu={(event) => event.preventDefault()}
      >
        {phase === "locked" ? <Square /> : <Mic />}
      </Button>
    </span>
  );
}
