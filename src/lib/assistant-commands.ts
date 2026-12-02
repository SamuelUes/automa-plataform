export type AssistantCommand = {
  name: string;
  label: string;
  description: string;
  group: "consulta" | "accion";
  insert: string;
};

export const ASSISTANT_COMMANDS: AssistantCommand[] = [
  { name: "briefing", label: "Briefing del día", description: "Resumen de lo que requiere tu atención", group: "consulta", insert: "Dame el briefing de hoy" },
  { name: "pendientes", label: "Trabajo pendiente", description: "Seguimientos, aprobaciones y tareas abiertas", group: "consulta", insert: "Muéstrame el trabajo pendiente: seguimientos, aprobaciones y tareas abiertas" },
  { name: "casos", label: "Buscar casos", description: "Filtra por cliente, estado o prioridad", group: "consulta", insert: "Busca casos: " },
  { name: "correos", label: "Buscar correos", description: "Bandeja, hilos y correos sin leer", group: "consulta", insert: "Busca correos: " },
  { name: "eventos", label: "Eventos de calendario", description: "Próximas reuniones y agenda", group: "consulta", insert: "Muéstrame los próximos eventos de mi calendario" },
  { name: "contactos", label: "Buscar contactos", description: "Clientes, proveedores y prospectos", group: "consulta", insert: "Busca contactos: " },
  { name: "documentos", label: "Buscar documentos", description: "Archivos analizados y creaciones", group: "consulta", insert: "Busca documentos: " },
  { name: "departamentos", label: "Panorama de departamentos", description: "Resumen por área de la organización", group: "consulta", insert: "Dame el panorama de los departamentos" },
  { name: "historial", label: "Buscar en historial", description: "Mensajes y acciones anteriores", group: "consulta", insert: "Busca en el historial: " },
  { name: "estado-tarea", label: "Estado de tarea", description: "Progreso del último plan en ejecución", group: "consulta", insert: "¿En qué estado está la última tarea?" },
  { name: "create-case", label: "Crear caso", description: "Nuevo caso operativo con cliente y prioridad", group: "accion", insert: "Crea un caso — título: " },
  { name: "create-event", label: "Crear evento", description: "Agenda en calendario — usa @user: para invitar", group: "accion", insert: "Crea un evento de calendario — título: " },
  { name: "follow-up", label: "Crear seguimiento", description: "Programa un seguimiento de un caso", group: "accion", insert: "Crea un seguimiento para " },
  { name: "draft-email", label: "Borrador de correo", description: "Redacta un email para revisión", group: "accion", insert: "Prepara un borrador de correo para " },
  { name: "delegate", label: "Delegar", description: "Asigna un caso a @user: o @dept:", group: "accion", insert: "Delega el caso a " },
  { name: "cancel-action", label: "Cancelar acción", description: "Cancela la acción pendiente del plan", group: "accion", insert: "Cancela la acción pendiente " },
];
