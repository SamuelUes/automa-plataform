import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const supabaseCredential = { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } };
const schedule = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.4,
  config: {
    name: 'NOTIF01 · Cada 45 minutos',
    position: [0, 0],
    parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 45 }] } },
  },
});

const loadOrganizations = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Organizaciones activas',
    position: [240, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'organizations', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [{ keyName: 'is_active', condition: 'eq', keyValue: 'true' }] } },
    credentials: supabaseCredential,
  },
});
const loadUsers = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Usuarios activos',
    position: [480, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'users', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [{ keyName: 'is_active', condition: 'eq', keyValue: 'true' }] } },
    credentials: supabaseCredential,
  },
});
const loadMemberships = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Membresías activas',
    position: [600, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'organization_members', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [{ keyName: 'is_active', condition: 'eq', keyValue: 'true' }] } },
    credentials: supabaseCredential,
  },
});
const loadContacts = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Clientes',
    position: [720, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'contacts', returnAll: true, filterType: 'none' },
    credentials: supabaseCredential,
  },
});
const loadCases = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Casos',
    position: [960, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'cases', returnAll: true, filterType: 'none' },
    credentials: supabaseCredential,
  },
});
const loadCaseAnalyses = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Análisis de casos',
    position: [1200, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'evaluations', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [{ keyName: 'evaluation_type', condition: 'eq', keyValue: 'case_analysis' }] } },
    credentials: supabaseCredential,
  },
});
const loadUrgentEmails = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Correos urgentes',
    position: [1440, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'emails', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [
      { keyName: 'direction', condition: 'eq', keyValue: 'inbound' },
      { keyName: 'evaluation', condition: 'eq', keyValue: 'urgent' },
    ] } },
    credentials: supabaseCredential,
  },
});
const loadCriticalEmails = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Correos críticos',
    position: [1680, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'emails', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [
      { keyName: 'direction', condition: 'eq', keyValue: 'inbound' },
      { keyName: 'evaluation', condition: 'eq', keyValue: 'critical' },
    ] } },
    credentials: supabaseCredential,
  },
});
const findOldestUrgentEmail = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Lógica · Determinar fecha mínima de respuesta',
    position: [1920, 0],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const urgent = [...$items('Supabase · Correos urgentes'), ...$items('Supabase · Correos críticos')].map((item) => item.json);
const dates = urgent.map((email) => Date.parse(email.received_at || email.created_at)).filter((value) => Number.isFinite(value));
return [{ json: { since: dates.length ? new Date(Math.min(...dates)).toISOString() : new Date().toISOString() } }];`,
    },
  },
});
const loadOutboundEmails = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Respuestas enviadas',
    position: [2160, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'emails', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [
      { keyName: 'direction', condition: 'eq', keyValue: 'outbound' },
      { keyName: 'sent_at', condition: 'gte', keyValue: expr("{{ $('Lógica · Determinar fecha mínima de respuesta').first().json.since }}") },
    ] } },
    credentials: supabaseCredential,
  },
});
const loadEmailConnections = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Propiedad de buzones',
    position: [2400, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'email_connections', returnAll: true, filterType: 'none' },
    credentials: supabaseCredential,
  },
});
const loadCalendars = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Calendarios',
    position: [2640, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'calendars', returnAll: true, filterType: 'none' },
    credentials: supabaseCredential,
  },
});
const loadCalendarEvents = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Eventos próximos',
    position: [2880, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'calendar_events', returnAll: true, filterType: 'manual', matchType: 'allFilters', filters: { conditions: [{ keyName: 'status', condition: 'eq', keyValue: 'confirmed' }] } },
    credentials: supabaseCredential,
  },
});
const loadExistingNotifications = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Avisos ya enviados',
    position: [3120, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'notifications', returnAll: true, filterType: 'string', filterString: 'notification_type=in.(missing_client_data,missing_case_data,upcoming_calendar_event,urgent_email_unanswered)' },
    credentials: supabaseCredential,
  },
});
const buildNotifications = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Lógica · Evaluar reglas y deduplicar',
    position: [3360, 0],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const rows = (name) => $items(name).map((item) => item.json);
const organizations = rows('Supabase · Organizaciones activas');
const users = rows('Supabase · Usuarios activos');
const memberships = rows('Supabase · Membresías activas');
const contacts = rows('Supabase · Clientes');
const cases = rows('Supabase · Casos');
const evaluations = rows('Supabase · Análisis de casos');
const urgentEmails = [...rows('Supabase · Correos urgentes'), ...rows('Supabase · Correos críticos')];
const outboundEmails = rows('Supabase · Respuestas enviadas');
const emailConnections = rows('Supabase · Propiedad de buzones');
const calendars = rows('Supabase · Calendarios');
const events = rows('Supabase · Eventos próximos');
const existingNotifications = rows('Supabase · Avisos ya enviados');
const activeOrganizations = new Set(organizations.filter((org) => org.is_active).map((org) => org.id));
const userIdentities = new Map(users.filter((user) => user.is_active).map((user) => [user.id, user]));
const activeUsers = memberships
  .filter((membership) => membership.is_active !== false && activeOrganizations.has(membership.organization_id))
  .map((membership) => {
    const identity = userIdentities.get(membership.user_id);
    return identity ? {
      ...identity,
      organization_id: membership.organization_id,
      department_id: membership.department_id || null,
      role: membership.role || null,
    } : null;
  })
  .filter(Boolean);
const userById = new Map(activeUsers.map((user) => [user.organization_id + ':' + user.id, user]));
const caseById = new Map(cases.map((record) => [record.id, record]));
const connectionById = new Map(emailConnections.map((connection) => [connection.id, connection]));
const calendarById = new Map(calendars.map((calendar) => [calendar.id, calendar]));
const analyzedCases = new Set(evaluations.filter((evaluation) => evaluation.evaluation_type === 'case_analysis').map((evaluation) => evaluation.case_id));
const previousKeys = new Set(existingNotifications.map((notification) => notification.dedupe_key).filter(Boolean));
const latestReplyByThread = new Map();
for (const email of outboundEmails) {
  if (!email.thread_id) continue;
  const sentAt = Date.parse(email.sent_at || email.created_at);
  if (!Number.isFinite(sentAt)) continue;
  latestReplyByThread.set(email.thread_id, Math.max(latestReplyByThread.get(email.thread_id) || 0, sentAt));
}
const activeCases = cases.filter((record) => activeOrganizations.has(record.organization_id) && !['resolved', 'closed', 'cancelled'].includes(record.status));
const candidates = new Map();
function departmentRecipients(organizationId, departmentId) {
  return departmentId ? activeUsers.filter((user) => user.organization_id === organizationId && user.department_id === departmentId) : [];
}
function caseRecipients(record) {
  const recipients = new Map();
  if (record.assigned_to) {
    const assigned = userById.get(record.organization_id + ':' + record.assigned_to);
    if (assigned) recipients.set(assigned.id, record.department_id || assigned.department_id || null);
  }
  for (const user of departmentRecipients(record.organization_id, record.department_id)) recipients.set(user.id, record.department_id);
  return recipients;
}
function put(record, recipient, type, rule, title, body, entityType, entityId, departmentId, href, entityLabel, details) {
  const dedupeKey = rule + ':' + entityId + ':' + recipient.id;
  if (previousKeys.has(dedupeKey) || candidates.has(dedupeKey)) return;
  candidates.set(dedupeKey, {
    organization_id: record.organization_id,
    user_id: recipient.id,
    department_id: departmentId || recipient.department_id || null,
    notification_type: type,
    title,
    body,
    entity_type: entityType,
    entity_id: entityId,
    metadata: { rule, href, entity_label: entityLabel, details },
    dedupe_key: dedupeKey,
  });
}
for (const contact of contacts) {
  if (!activeOrganizations.has(contact.organization_id)) continue;
  const linkedCases = activeCases.filter((record) => record.organization_id === contact.organization_id && record.contact_id === contact.id);
  const recipients = new Map();
  for (const record of linkedCases) for (const [userId, departmentId] of caseRecipients(record)) recipients.set(userId, { id: userId, department_id: departmentId });
  if (!recipients.size) continue;
  const label = contact.name || contact.email || contact.company || 'Cliente';
  const missing = [];
  if (!String(contact.physical_address || '').trim()) missing.push(['physical_address', 'dirección física']);
  if (!String(contact.name || '').trim()) missing.push(['name', 'nombre']);
  if (!String(contact.email || '').trim() && !String(contact.phone || '').trim()) missing.push(['contact_method', 'correo o teléfono']);
  for (const [field, fieldLabel] of missing) {
    for (const recipient of recipients.values()) put(contact, recipient, 'missing_client_data', 'client_missing_' + field, 'Información pendiente del cliente', label + ': falta ' + fieldLabel + '.', 'contact', contact.id, recipient.department_id, '/contacts?contactId=' + encodeURIComponent(contact.id), label, { missing_field: field, missing_label: fieldLabel, company: contact.company || null });
  }
}
for (const record of activeCases) {
  const recipients = caseRecipients(record);
  if (!recipients.size) continue;
  const metadata = record.metadata && typeof record.metadata === 'object' ? record.metadata : {};
  const amount = ['amount', 'monto', 'deal_amount', 'total', 'value'].map((key) => metadata[key]).find((value) => value !== null && value !== undefined && String(value).trim() !== '');
  const caseLabel = 'Caso #' + record.case_number + ' · ' + String(record.title || 'Sin título');
  if (metadata.requires_amount === true && amount === undefined) {
    for (const [userId, departmentId] of recipients) put(record, { id: userId }, 'missing_case_data', 'case_missing_amount', 'Falta un monto requerido', 'Registra el monto requerido para continuar.', 'case', record.id, departmentId, '/cases/' + record.id, caseLabel, { case_number: record.case_number, case_title: record.title || null, priority: record.priority || null, missing_field: 'amount' });
  }
  if (!analyzedCases.has(record.id)) {
    for (const [userId, departmentId] of recipients) put(record, { id: userId }, 'missing_case_data', 'case_missing_analysis', 'Caso sin análisis', 'Este caso aún no tiene análisis registrado.', 'case', record.id, departmentId, '/cases/' + record.id, caseLabel, { case_number: record.case_number, case_title: record.title || null, priority: record.priority || null, missing_field: 'case_analysis' });
  }
}
function emailSenderLabel(value) {
  let sender = value;
  if (typeof sender === 'string') {
    try { sender = JSON.parse(sender); } catch { return sender; }
  }
  if (sender && typeof sender === 'object') return sender.name || sender.email || null;
  return null;
}
for (const email of urgentEmails) {
  if (!activeOrganizations.has(email.organization_id) || email.direction !== 'inbound') continue;
  const receivedAt = Date.parse(email.received_at || email.created_at);
  if (!Number.isFinite(receivedAt)) continue;
  const latestReply = email.thread_id ? latestReplyByThread.get(email.thread_id) || 0 : 0;
  if (latestReply > receivedAt) continue;
  const recipients = new Map();
  const linkedCase = email.case_id ? caseById.get(email.case_id) : null;
  if (linkedCase && linkedCase.organization_id === email.organization_id) {
    for (const [userId, departmentId] of caseRecipients(linkedCase)) recipients.set(userId, departmentId);
  }
  if (email.department_id) for (const user of departmentRecipients(email.organization_id, email.department_id)) recipients.set(user.id, email.department_id);
  const connection = email.email_connection_id ? connectionById.get(email.email_connection_id) : null;
  if (connection?.owner_type === 'personal' && connection.user_id) {
    const owner = userById.get(email.organization_id + ':' + connection.user_id);
    if (owner) recipients.set(owner.id, owner.department_id || null);
  }
  if (connection?.owner_type === 'department' && connection.department_id) {
    for (const user of departmentRecipients(email.organization_id, connection.department_id)) recipients.set(user.id, connection.department_id);
  }
  const subject = String(email.subject || '').trim() || 'Correo urgente';
  const sender = emailSenderLabel(email.sender);
  const body = [sender ? 'De: ' + sender : null, subject].filter(Boolean).join(' · ');
  for (const [userId, departmentId] of recipients) put(email, { id: userId }, 'urgent_email_unanswered', 'urgent_email_unanswered', 'Correo urgente sin respuesta', body, 'email', email.id, departmentId, '/emails?emailId=' + encodeURIComponent(email.id), subject, { sender, received_at: email.received_at || email.created_at, priority: email.evaluation || null, case_number: linkedCase?.case_number || null });
}
const now = Date.now();
const horizon = now + 24 * 60 * 60 * 1000;
for (const event of events) {
  if (!activeOrganizations.has(event.organization_id) || event.status !== 'confirmed') continue;
  const startsAt = Date.parse(event.start_at);
  if (!Number.isFinite(startsAt) || startsAt < now || startsAt > horizon) continue;
  const recipients = new Map();
  const calendar = calendarById.get(event.calendar_id);
  if (calendar?.calendar_type === 'personal' && calendar.user_id) {
    const owner = userById.get(event.organization_id + ':' + calendar.user_id);
    if (owner) recipients.set(owner.id, owner.department_id || null);
  } else if (calendar?.calendar_type === 'department' && calendar.department_id) {
    for (const user of departmentRecipients(event.organization_id, calendar.department_id)) recipients.set(user.id, calendar.department_id);
  } else {
    for (const user of activeUsers.filter((candidate) => candidate.organization_id === event.organization_id)) recipients.set(user.id, user.department_id || null);
  }
  const linkedCase = event.case_id ? caseById.get(event.case_id) : null;
  if (linkedCase && linkedCase.organization_id === event.organization_id) {
    for (const [userId, departmentId] of caseRecipients(linkedCase)) recipients.set(userId, departmentId);
  }
  const title = String(event.title || '').trim() || 'Evento próximo';
  const body = title + ' · ' + new Date(startsAt).toISOString();
  for (const [userId, departmentId] of recipients) put(event, { id: userId }, 'upcoming_calendar_event', 'upcoming_calendar_event', 'Evento próximo', body, 'calendar_event', event.id, departmentId, '/calendar?eventId=' + encodeURIComponent(event.id), title, { start_at: event.start_at, end_at: event.end_at, location: event.location || null, case_number: linkedCase?.case_number || null });
}
return [...candidates.values()].map((notification) => ({ json: notification }));`,
    },
  },
});
const saveNotifications = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Crear avisos individuales',
    position: [3600, 0],
    parameters: {
      resource: 'row',
      operation: 'create',
      tableId: 'notifications',
      dataToSend: 'autoMapInputData',
      inputsToIgnore: '',
    },
    credentials: supabaseCredential,
  },
});

const whatsappSchedule = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.4,
  config: {
    name: 'NOTIF01 · WhatsApp 7:00, 12:00 y 17:00 CDMX',
    position: [0, 520],
    parameters: {
      rule: { interval: [
        { field: 'days', triggerAtHour: 7, triggerAtMinute: 0 },
        { field: 'days', triggerAtHour: 12, triggerAtMinute: 0 },
        { field: 'days', triggerAtHour: 17, triggerAtMinute: 0 },
      ] },
    },
  },
});
const loadPendingWhatsAppNotifications = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Avisos WhatsApp pendientes',
    position: [240, 520],
    executeOnce: true,
    parameters: {
      resource: 'row', operation: 'getAll', tableId: 'notifications', returnAll: true,
      filterType: 'string',
      filterString: 'notification_type=in.(missing_client_data,missing_case_data,upcoming_calendar_event,urgent_email_unanswered)&whatsapp_delivered=eq.false&whatsapp_status=is.null&user_id=not.is.null',
      orderBy: 'created_at.asc',
    },
    credentials: supabaseCredential,
  },
});
const loadWhatsAppUsers = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Usuarios WhatsApp activos',
    position: [480, 520],
    executeOnce: true,
    parameters: {
      resource: 'row', operation: 'getAll', tableId: 'users', returnAll: true,
      filterType: 'string', filterString: 'is_active=eq.true&whatsapp_phone=not.is.null',
    },
    credentials: supabaseCredential,
  },
});
const formatWhatsAppDigests = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Lógica · Agrupar avisos WhatsApp nuevos',
    position: [720, 520],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const notifications = $items('Supabase · Avisos WhatsApp pendientes').map((item) => item.json).filter((item) => item.id && item.user_id);
const users = new Map($items('Supabase · Usuarios WhatsApp activos').map((item) => [item.json.id, item.json]));
const groups = new Map();
for (const notification of notifications) {
  const user = users.get(notification.user_id);
  const to = String(user?.whatsapp_phone || '').trim().replace(/^whatsapp:/i, '');
  if (!user || !/^\\+[1-9]\\d{7,14}$/.test(to)) continue;
  if (!groups.has(user.id)) groups.set(user.id, { userId: user.id, to, name: user.full_name || 'Hola', notifications: [] });
  groups.get(user.id).notifications.push(notification);
}
const maxLength = 3500;
const output = [];
for (const group of groups.values()) {
  let notificationRows = [];
  let body = 'Hola ' + group.name + ', tienes estos avisos nuevos:';
  for (const notification of group.notifications) {
    const line = '• ' + notification.title + (notification.body ? ': ' + notification.body : '');
    if ((body + '\\n' + line).length > maxLength && notificationRows.length) {
      output.push({ json: { userId: group.userId, name: group.name, to: group.to, notifications: notificationRows, batchId: notificationRows[0].id, message: body } });
      notificationRows = [];
      body = 'Hola ' + group.name + ', tienes estos avisos nuevos:';
    }
    body += '\\n' + line;
    notificationRows.push(notification);
  }
  if (notificationRows.length) output.push({ json: { userId: group.userId, name: group.name, to: group.to, notifications: notificationRows, batchId: notificationRows[0].id, message: body } });
}
return output;`,
    },
  },
});
const claimWhatsAppDigest = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Reservar avisos WhatsApp',
    position: [960, 520],
    parameters: {
      resource: 'row', operation: 'update', tableId: 'notifications',
      filterType: 'string',
      filterString: expr("{{ 'id=in.(' + $json.notifications.map((notification) => notification.id).join(',') + ')&whatsapp_delivered=eq.false&whatsapp_status=is.null' }}"),
      dataToSend: 'defineBelow',
      fieldsUi: { fieldValues: [
        { fieldId: 'whatsapp_batch_id', fieldValue: expr('{{ $json.batchId }}') },
        { fieldId: 'whatsapp_status', fieldValue: 'processing' },
      ] },
    },
    credentials: supabaseCredential,
  },
});
const prepareClaimedWhatsAppDigest = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'Lógica · Confirmar avisos WhatsApp reservados',
    position: [1200, 520],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const claimed = new Map();
for (const item of $input.all()) {
  const row = item.json;
  if (!row.whatsapp_batch_id || !row.id) continue;
  if (!claimed.has(row.whatsapp_batch_id)) claimed.set(row.whatsapp_batch_id, new Set());
  claimed.get(row.whatsapp_batch_id).add(row.id);
}
const prepared = $items('Lógica · Agrupar avisos WhatsApp nuevos').map((item) => item.json);
const output = [];
for (const digest of prepared) {
  const ids = claimed.get(digest.batchId);
  if (!ids?.size) continue;
  const notifications = digest.notifications.filter((notification) => ids.has(notification.id));
  if (!notifications.length) continue;
  const message = ['Hola ' + (digest.name || 'Hola') + ', tienes estos avisos nuevos:', ...notifications.map((notification) => '• ' + notification.title + (notification.body ? ': ' + notification.body : ''))].join('\\n');
  output.push({ json: { batchId: digest.batchId, userId: digest.userId, to: digest.to, notificationIds: notifications.map((notification) => notification.id), message } });
}
return output;`,
    },
  },
});
const sendWhatsAppDigest = node({
  type: 'n8n-nodes-base.twilio',
  version: 1,
  config: {
    name: 'Twilio · Enviar resumen WhatsApp',
    position: [1440, 520],
    parameters: {
      resource: 'sms', operation: 'send',
      from: '+14155238886',
      to: expr("{{ $('Lógica · Confirmar avisos WhatsApp reservados').item.json.to }}"),
      toWhatsapp: true,
      message: expr("{{ $('Lógica · Confirmar avisos WhatsApp reservados').item.json.message }}"),
      options: { statusCallback: expr("{{ 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/twilio-whatsapp-status?batch_id=' + $('Lógica · Confirmar avisos WhatsApp reservados').item.json.batchId }}") },
    },
    credentials: { twilioApi: { id: 'IH4dnh4V8sn2r0bZ', name: 'Twilio account' } },
  },
});
const recordWhatsAppSid = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Registrar SID WhatsApp',
    position: [1680, 520],
    parameters: {
      resource: 'row', operation: 'update', tableId: 'notifications',
      filterType: 'string',
      filterString: expr("{{ 'whatsapp_batch_id=eq.' + $('Lógica · Confirmar avisos WhatsApp reservados').item.json.batchId }}"),
      dataToSend: 'defineBelow',
      fieldsUi: { fieldValues: [
        { fieldId: 'whatsapp_message_sid', fieldValue: expr('{{ $json.sid }}') },
        { fieldId: 'whatsapp_sent_at', fieldValue: expr('{{ $now.toISO() }}') },
      ] },
    },
    credentials: supabaseCredential,
  },
});

export default workflow('notif01-deterministic-alerts', 'NOTIF01 · Avisos automáticos determinísticos')
  .add(schedule)
  .to(loadOrganizations)
  .to(loadUsers)
  .to(loadMemberships)
  .to(loadContacts)
  .to(loadCases)
  .to(loadCaseAnalyses)
  .to(loadUrgentEmails)
  .to(loadCriticalEmails)
  .to(findOldestUrgentEmail)
  .to(loadOutboundEmails)
  .to(loadEmailConnections)
  .to(loadCalendars)
  .to(loadCalendarEvents)
  .to(loadExistingNotifications)
  .to(buildNotifications)
  .to(saveNotifications)
  .group('Leer datos operativos', [loadOrganizations, loadUsers, loadMemberships, loadContacts, loadCases, loadCaseAnalyses, loadUrgentEmails, loadCriticalEmails, findOldestUrgentEmail, loadOutboundEmails, loadEmailConnections, loadCalendars, loadCalendarEvents, loadExistingNotifications], {
    description: 'Consulta registros por organización para calcular avisos sin modelos de lenguaje.',
  })
  .group('Aplicar reglas e insertar avisos', [buildNotifications, saveNotifications], {
    description: 'Evalúa faltantes, agenda y correo; inserta un aviso deduplicado por destinatario.',
  })
  .add(whatsappSchedule)
  .to(loadPendingWhatsAppNotifications)
  .to(loadWhatsAppUsers)
  .to(formatWhatsAppDigests)
  .to(claimWhatsAppDigest)
  .to(prepareClaimedWhatsAppDigest)
  .to(sendWhatsAppDigest)
  .to(recordWhatsAppSid)
  .group('Enviar avisos WhatsApp nuevos', [loadPendingWhatsAppNotifications, loadWhatsAppUsers, formatWhatsAppDigests, claimWhatsAppDigest, prepareClaimedWhatsAppDigest, sendWhatsAppDigest, recordWhatsAppSid], {
    description: 'En los horarios programados, agrupa avisos pendientes por usuario, los envía y registra el estado de entrega de Twilio.',
  });
