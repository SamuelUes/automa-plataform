export type AssistantAttachment = {
  id: string;
  name: string;
  size?: number;
  mimeType?: string;
};
import type { AssistantSelectionForm } from "@/components/assistant/selection-form";
import type { ContextTargetKind } from "@/lib/context-targets";

export type AssistantContextRef = {
  type: ContextTargetKind | string;
  id: string;
  label?: string;
  detail?: string;
  href?: string;
  case_id?: string | null;
};

export type AssistantMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  createdAtIso?: string;
  requestId?: string | null;
  action?: { 
    intent: string; 
    label: string; 
    requiresConfirmation: boolean; 
    caseId?: string; 
    taskId?: string 
  };
  form?: AssistantSelectionForm;
  forms?: Array<AssistantSelectionForm & { task_id?: string }>;
  taskResults?: Array<{ taskId: string; label?: string; status: string; actionType?: string; creationId?: string; summary?: string; analysis?: string; error?: string }>;
  creationRefs?: Array<{ creation_id: string; task_id?: string }>;
  contextRefs?: AssistantContextRef[];
  draft?: { draftId?: string; subject?: string; recipients?: string[]; body?: string; caseId?: string; status?: string };
  attachments?: AssistantAttachment[];
};

export const initialAssistantMessages: AssistantMessage[] = [
  { id: "msg-1", role: "assistant", content: "Buenos días. Soy Pulso, tu asistente ejecutivo. Puedo ayudarte a revisar casos, encontrar correos y preparar acciones sobre tu operación.", createdAt: "09:41" },
  { id: "msg-2", role: "user", content: "¿Qué tengo pendiente?", createdAt: "09:42" },
  { id: "msg-3", role: "assistant", content: "Tienes 4 asuntos que requieren atención: una aprobación urgente del caso #184, un caso sin decisión en Operaciones, un seguimiento vencido y una respuesta pendiente de verificación.", createdAt: "09:42" },
];
