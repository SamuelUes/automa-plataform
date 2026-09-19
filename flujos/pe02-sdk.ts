// @ts-expect-error - virtual module resolved by the n8n Workflow SDK MCP server, not a project dependency
import { workflow, node, trigger, expr } from '@n8n/workflow-sdk';

const ANALYSIS_SYSTEM_PROMPT = `You are Pulso's case-analysis component (PE02) inside a debt-collection operations platform. Analyze ONLY the supplied case-scoped context: case, emails, approvals, email_drafts, actions, evaluations, follow_ups, delegations, workflow_executions, workflow_events, conversation and messages. Every fact must come from that context; never invent IDs, emails, payments, people or completed actions. Never send emails, mutate data, or claim that an action already happened.

Return exactly one JSON object with no markdown fences:
{
  "outcome": "ANALYZED" | "REQUIRE_APPROVAL",
  "summary": "resumen ejecutivo del caso en espanol (max 600 caracteres)",
  "draft": "analisis completo en espanol usando markdown: situacion actual, hallazgos clave, riesgos, plan de accion propuesto paso a paso",
  "reasoning": "justificacion breve de la decision",
  "priority": "low" | "normal" | "high" | "urgent" | "critical",
  "confidence": number between 0 and 1,
  "requires_approval": boolean,
  "requires_human": boolean,
  "authorized": boolean,
  "recommended_actions": [ { "action": string, "target_workflow_code": string | null, "reason": string, "payload": object } ],
  "target_workflow_code": string | null,
  "action": string | null,
  "payload": object | null,
  "extracted": {
    "amount": number | null,
    "currency": string | null,
    "deadline": "YYYY-MM-DD" | null,
    "client_name": string | null,
    "client_email": string | null,
    "client_company": string | null,
    "evidence": "breve nota de donde salio cada dato (correo, aprobacion, borrador) o null"
  }
}

Rules:
- First pick the case's primary counterparty: the external person appearing in the MOST distinct raw records — count ONLY emails, messages, drafts and follow_ups (approvals/evaluations/actions are prior analysis output, never evidence; do not count them). Count by person/name, not just by exact address — the same person writing from two addresses counts twice. Exclude automated/system senders (no-reply, noreply, notifications, mailer-daemon, postmaster, microsoft, onedrive, account-security) and internal/own-team addresses. A single high-value email never outweighs repeated appearances; when tied, prefer the party most related to the case title/description.
- client_name/client_email/client_company describe ONLY that primary counterparty. If no clear external counterparty exists, all three stay null.
- amount/currency/deadline = values mentioned in raw records involving that primary counterparty (its emails, messages, drafts, replies to it). If that counterparty's records mention no amount or deadline, leave them null — never import figures from other parties' records or from prior analysis output. currency = ISO code (USD, MXN...) when stated; deadline = explicit due/commitment date, prefer the next upcoming.
- Use null for fields with no supporting evidence; never invent amounts, names or emails. evidence = brief note citing which records back each field.
- requires_approval = true whenever the plan proposes any mutating action (send_email, delegate_case, verify_case, resolve_case, close_case, approve_email). The result then waits for human validation.
- authorized = true only when no mutating follow-up is needed; then target_workflow_code, action and payload stay null.
- Auto-dispatch (authorized=true with target_workflow_code) is allowed only for safe next steps: create_email_draft to PE03 or schedule_follow_up to PE06, and only when it is the single unambiguous next step. Otherwise keep actions inside recommended_actions with requires_approval=true.
- recommended_actions stays empty when the case needs no follow-up.
- Write summary, draft and reasoning in Spanish; keep enum values in English.`;

const caseWebhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'PE02 Case Webhook',
    position: [-1640, 0],
    parameters: {
      httpMethod: 'POST',
      path: 'prologistica-pe02',
      authentication: 'headerAuth',
      responseMode: 'responseNode',
      options: {},
    },
    credentials: { httpHeaderAuth: { id: 'Pc04UURgPB7W4Fuf', name: 'Header Auth account' } },
  },
});

const validateInput = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'PE02 · Validate analysis command',
    position: [-1400, 0],
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const body = $input.first().json.body || {};
const rawInput = body.input_data && typeof body.input_data === 'object' ? body.input_data : {};
const nestedPayload = rawInput.payload && typeof rawInput.payload === 'object' && !Array.isArray(rawInput.payload) ? rawInput.payload : null;
const inputData = nestedPayload ? { ...rawInput, ...nestedPayload } : rawInput;
if (body.workflow_code !== 'PE02') throw new Error('INVALID_WORKFLOW_CODE');
if (!body.organization_id) throw new Error('MISSING_ORGANIZATION_ID');
if (!body.workflow_execution_id) throw new Error('MISSING_WORKFLOW_EXECUTION_ID');
if (!body.case_id) throw new Error('MISSING_CASE_ID');
return [{ json: { body: { ...body, input_data: inputData } } }];`,
    },
  },
});

const loadEmails = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case emails',
    position: [-1160, 300],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'emails',
      limit: 20,
      orderBy: 'received_at.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const loadFollowUps = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case follow-ups',
    position: [-920, 300],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'follow_ups',
      limit: 20,
      orderBy: 'scheduled_for.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const loadApprovals = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case approvals',
    position: [-680, 300],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'approvals',
      limit: 20,
      orderBy: 'requested_at.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const loadDrafts = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case drafts',
    position: [-1160, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'email_drafts',
      limit: 20,
      orderBy: 'created_at.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const loadExecutions = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case executions',
    position: [-920, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'workflow_executions',
      limit: 20,
      orderBy: 'started_at.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const loadEvents = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load case events',
    position: [-680, 0],
    alwaysOutputData: true,
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'getAll',
      tableId: 'workflow_events',
      limit: 20,
      orderBy: 'created_at.desc',
      matchType: 'allFilters',
      filters: {
        conditions: [
          { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { keyName: 'case_id', condition: 'eq', keyValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const buildContext = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'PE02 · Build analysis context',
    position: [-440, 0],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const body = $('PE02 · Validate analysis command').item.json.body;
const inputData = body.input_data || {};
const injected = inputData.context && typeof inputData.context === 'object' ? inputData.context : {};
const loadRows = (nodeName) => ($(nodeName).all() || []).map((item) => item.json).filter((row) => row && row.id);
const emailRows = loadRows('Supabase · Load case emails');
const followUpRows = loadRows('Supabase · Load case follow-ups');
const approvalRows = loadRows('Supabase · Load case approvals');
const draftRows = loadRows('Supabase · Load case drafts');
const executionRows = loadRows('Supabase · Load case executions');
const eventRows = loadRows('Supabase · Load case events');
const mergeById = (injectedRows, freshRows) => {
  const map = new Map();
  for (const row of Array.isArray(injectedRows) ? injectedRows : []) {
    if (row && row.id) map.set(String(row.id), row);
  }
  for (const row of Array.isArray(freshRows) ? freshRows : []) {
    if (row && row.id) map.set(String(row.id), { ...(map.get(String(row.id)) || {}), ...row });
  }
  return [...map.values()];
};
const trimText = (value, max) => (typeof value === 'string' && value.length > max ? value.slice(0, max) : value);
const emails = mergeById(injected.emails, emailRows)
  .filter((email) => email.case_id === body.case_id)
  .map((email) => ({
    id: email.id, case_id: email.case_id, thread_id: email.thread_id, direction: email.direction, subject: email.subject,
    sender: email.sender, recipients: email.recipients, received_at: email.received_at, sent_at: email.sent_at,
    created_at: email.created_at,
    body_text: trimText(email.body_text, 2000),
  }));
const messages = (injected.messages || []).map((message) => ({
  id: message.id, role: message.role, sender_type: message.sender_type,
  content: trimText(message.content, 1200), created_at: message.created_at,
}));
const drafts = draftRows.map((row) => ({
  id: row.id, status: row.status, to_address: row.to_address, subject: row.subject,
  provider: row.provider, model: row.model, created_at: row.created_at, updated_at: row.updated_at,
  approved_at: row.approved_at, sent_at: row.sent_at,
}));
const executions = executionRows.map((row) => ({
  id: row.id, workflow_id: row.workflow_id, action_id: row.action_id, decision_id: row.decision_id,
  command_id: row.command_id, status: row.status, trigger_type: row.trigger_type,
  n8n_execution_id: row.n8n_execution_id, started_at: row.started_at, finished_at: row.finished_at,
}));
const events = eventRows.map((row) => ({
  id: row.id, event_type: row.event_type, workflow_execution_id: row.workflow_execution_id, created_at: row.created_at,
}));
const approvals = mergeById(injected.approvals, approvalRows).map((row) => ({
  id: row.id, status: row.status, action_id: row.action_id || null, case_id: row.case_id || null,
  requested_from: row.requested_from || null, requested_at: row.requested_at || null, responded_at: row.responded_at || null,
  outcome: row.decision && typeof row.decision === 'object' ? row.decision.outcome || null : null,
}));
const actions = (Array.isArray(injected.actions) ? injected.actions : []).map((row) => ({
  id: row.id, action_type: row.action_type, status: row.status, workflow_name: row.workflow_name,
  created_at: row.created_at, completed_at: row.completed_at || null,
}));
const evaluations = (Array.isArray(injected.evaluations) ? injected.evaluations : []).map((row) => ({
  id: row.id, evaluation_type: row.evaluation_type, decision: row.decision, confidence: row.confidence,
  priority: row.priority, requires_human: row.requires_human, requires_approval: row.requires_approval,
  model: row.model, created_at: row.created_at,
}));
const followUps = mergeById(injected.follow_ups, followUpRows);
const context = {
  analyzed_at: new Date().toISOString(),
  source_refs: {
    case_id: body.case_id,
    workflow_execution_id: body.workflow_execution_id,
    conversation_id: (injected.source_refs && injected.source_refs.conversation_id) || body.conversation_id || null,
  },
  case: injected.case || null,
  emails,
  approvals,
  email_drafts: drafts,
  actions,
  evaluations,
  follow_ups: followUps,
  delegations: injected.delegations || [],
  workflow_executions: executions,
  workflow_events: events,
  conversation: injected.conversation || null,
  messages,
};
return [{ json: { body, context, counts: { emails: emails.length, approvals: context.approvals.length, drafts: drafts.length, actions: context.actions.length, executions: executions.length, events: events.length, messages: messages.length } } }];`,
    },
  },
});

const anthropicGenerate = node({
  type: '@n8n/n8n-nodes-langchain.anthropic',
  version: 1,
  config: {
    name: 'Anthropic · Generate case analysis',
    position: [-200, 0],
    onError: 'continueErrorOutput',
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 500,
    parameters: {
      resource: 'text',
      operation: 'message',
      modelId: { __rl: true, mode: 'id', value: 'claude-sonnet-4-5-20250929' },
      messages: {
        values: [
          { content: expr("{{ JSON.stringify({ task: 'analyze_case', case_id: $('PE02 Case Webhook').item.json.body.case_id, context: $('PE02 · Build analysis context').item.json.context }) }}") },
        ],
      },
      options: { system: ANALYSIS_SYSTEM_PROMPT, maxTokens: 4096, temperature: 0.3 },
    },
    credentials: { anthropicApi: { id: 'bzHihUrwYleWxqdA', name: 'Anthropic account' } },
  },
});

const openaiFallback = node({
  type: '@n8n/n8n-nodes-langchain.openAi',
  version: 2.3,
  config: {
    name: 'OpenAI · Generate case analysis (fallback)',
    position: [-200, 260],
    onError: 'continueErrorOutput',
    parameters: {
      resource: 'text',
      operation: 'response',
      modelId: { __rl: true, mode: 'list', value: 'gpt-5.6-luna', cachedResultName: 'GPT-5.6-LUNA' },
      responses: {
        values: [
          { role: 'system', content: expr('{{ $node["Anthropic · Generate case analysis"].parameter.options.system }}') },
          { content: expr("{{ JSON.stringify({ task: 'analyze_case', case_id: $('PE02 Case Webhook').item.json.body.case_id, context: $('PE02 · Build analysis context').item.json.context }) }}") },
        ],
      },
      builtInTools: {},
      options: {
        instructions: 'Return exactly one JSON object with keys outcome, summary, draft, reasoning, priority, confidence, requires_approval, requires_human, authorized, recommended_actions, target_workflow_code, action, payload, extracted. extracted = { amount, currency, deadline, client_name, client_email, client_company, evidence }: client_* = the external counterparty appearing in the MOST raw records — count ONLY emails, messages, drafts and follow_ups (approvals/evaluations/actions are prior analysis output, never evidence), counted by person/name across addresses, excluding automated/system senders; amount/currency/deadline only from raw records involving that counterparty, null otherwise; null when no evidence. Spanish narrative, enum values in English. Use only the supplied case context; never invent facts or perform writes.',
        maxTokens: 4096,
      },
    },
    credentials: { openAiApi: { id: 'FzA4tcnL80Iyr5ll', name: 'OpenAI account' } },
  },
});

const normalizeAnalysis = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'PE02 · Normalize analysis',
    position: [40, 0],
    executeOnce: true,
    parameters: {
      mode: 'runOnceForAllItems',
      jsCode: `const input = $input.first().json || {};
const outputText = Array.isArray(input.output)
  ? input.output.flatMap((entry) => Array.isArray(entry?.content) ? entry.content : []).find((entry) => entry?.type === 'output_text')?.text
  : null;
const contentText = Array.isArray(input.content)
  ? input.content.filter((entry) => entry && (entry.type === 'text' || entry.type === 'output_text')).map((entry) => entry.text || '').join('\\n')
  : null;
const candidates = [input.text, typeof input.content === 'string' ? input.content : null, outputText, contentText, input.output_text]
  .filter((value) => typeof value === 'string' && value.trim());
const rawText = String(candidates[0] || '').trim();
if (!rawText) throw new Error('EMPTY_ANALYSIS_MODEL_OUTPUT');
const cleaned = rawText
  .replace(/^\\uFEFF/, '')
  .replace(/^\`\`\`(?:json)?\\s*/i, '')
  .replace(/\\s*\`\`\`$/i, '')
  .trim();
const jsonCandidates = [cleaned];
const firstBrace = cleaned.indexOf('{');
const lastBrace = cleaned.lastIndexOf('}');
if (firstBrace >= 0 && lastBrace > firstBrace) jsonCandidates.push(cleaned.slice(firstBrace, lastBrace + 1));
let analysis = null;
for (const candidate of jsonCandidates) {
  try {
    const parsed = JSON.parse(candidate);
    analysis = typeof parsed === 'string' ? JSON.parse(parsed) : parsed;
    break;
  } catch {
    // Try the next normalized representation.
  }
}
if (!analysis || typeof analysis !== 'object') throw new Error('INVALID_ANALYSIS_JSON');
const priorities = ['low', 'normal', 'high', 'urgent', 'critical'];
const safeAutoDispatch = { create_email_draft: 'PE03', schedule_follow_up: 'PE06' };
const mutatingActions = ['send_email', 'delegate_case', 'verify_case', 'resolve_case', 'close_case', 'approve_email'];
const recommended = Array.isArray(analysis.recommended_actions)
  ? analysis.recommended_actions.filter((a) => a && typeof a === 'object' && typeof a.action === 'string').slice(0, 8)
  : [];
const rawExtracted = analysis.extracted && typeof analysis.extracted === 'object' && !Array.isArray(analysis.extracted) ? analysis.extracted : {};
const asText = (v) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, 300) : null);
const extracted = {
  amount: typeof rawExtracted.amount === 'number' && isFinite(rawExtracted.amount) && rawExtracted.amount >= 0 ? rawExtracted.amount : null,
  currency: asText(rawExtracted.currency),
  deadline: typeof rawExtracted.deadline === 'string' && /^\\d{4}-\\d{2}-\\d{2}/.test(rawExtracted.deadline) ? rawExtracted.deadline.slice(0, 10) : null,
  client_name: asText(rawExtracted.client_name),
  client_email: typeof rawExtracted.client_email === 'string' && /^[^@\\s]+@[^@\\s]+\\.[^@\\s]+$/.test(rawExtracted.client_email.trim()) ? rawExtracted.client_email.trim().slice(0, 200) : null,
  client_company: asText(rawExtracted.client_company),
  evidence: asText(rawExtracted.evidence),
};
const hasExtracted = extracted.amount !== null || extracted.deadline !== null || extracted.client_name !== null || extracted.client_email !== null || extracted.client_company !== null;
const hasMutatingPlan = recommended.some((a) => mutatingActions.includes(a.action));
const provider = Array.isArray(input.output) || typeof input.output_text === 'string' ? 'openai' : 'anthropic';
const model = provider === 'openai' ? 'gpt-5.6-luna' : 'claude-sonnet-4-5-20250929';
const requiresApproval = analysis.requires_approval === true || analysis.requires_human === true || hasMutatingPlan;
const authorized = requiresApproval ? false : analysis.authorized !== false;
let target = null;
let actionType = null;
let actionPayload = null;
if (authorized && !requiresApproval && typeof analysis.target_workflow_code === 'string' && typeof analysis.action === 'string' && safeAutoDispatch[analysis.action] === analysis.target_workflow_code) {
  target = analysis.target_workflow_code;
  actionType = analysis.action;
  actionPayload = analysis.payload && typeof analysis.payload === 'object' && !Array.isArray(analysis.payload) ? analysis.payload : {};
}
const decision = {
  outcome: typeof analysis.outcome === 'string' ? analysis.outcome : requiresApproval ? 'REQUIRE_APPROVAL' : 'ANALYZED',
  summary: typeof analysis.summary === 'string' ? analysis.summary : null,
  draft: typeof analysis.draft === 'string' && analysis.draft.trim() ? analysis.draft : typeof analysis.summary === 'string' ? analysis.summary : 'Analisis del caso completado.',
  reasoning: typeof analysis.reasoning === 'string' ? analysis.reasoning : null,
  reason: typeof analysis.reasoning === 'string' ? analysis.reasoning : requiresApproval ? 'El analisis del caso requiere validacion humana.' : null,
  priority: priorities.includes(analysis.priority) ? analysis.priority : null,
  confidence: typeof analysis.confidence === 'number' && analysis.confidence >= 0 && analysis.confidence <= 1 ? analysis.confidence : null,
  requires_approval: requiresApproval,
  requires_human: analysis.requires_human === true || hasMutatingPlan,
  authorized,
  recommended_actions: recommended,
  target_workflow_code: target,
  action: actionType,
  payload: actionPayload,
  extracted: hasExtracted ? extracted : null,
  model,
};
return [{ json: { decision, provider, model } }];`,
    },
  },
});

const recordEvent = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Record PE02 event',
    position: [280, 0],
    executeOnce: true,
    parameters: {
      resource: 'row',
      operation: 'create',
      tableId: 'workflow_events',
      fieldsUi: {
        fieldValues: [
          { fieldId: 'organization_id', fieldValue: expr("{{ $('PE02 Case Webhook').item.json.body.organization_id }}") },
          { fieldId: 'workflow_execution_id', fieldValue: expr("{{ $('PE02 Case Webhook').item.json.body.workflow_execution_id }}") },
          { fieldId: 'case_id', fieldValue: expr("{{ $('PE02 Case Webhook').item.json.body.case_id }}") },
          { fieldId: 'event_type', fieldValue: 'pe02.analysis.completed' },
          { fieldId: 'event_data', fieldValue: expr('{{ JSON.stringify($json) }}') },
          { fieldId: 'idempotency_key', fieldValue: expr("{{ $('PE02 Case Webhook').item.json.body.workflow_execution_id }}") },
        ],
      },
    },
    credentials: { supabaseApi: { id: 'yeaLzMdZMmoTErwP', name: 'Supabase account' } },
  },
});

const callbackSuccess = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.5,
  config: {
    name: 'Callback workflow-bridge',
    position: [520, 0],
    executeOnce: true,
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/workflow-bridge',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendHeaders: true,
      headerParameters: { parameters: [] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr(`{{ JSON.stringify({
        workflow_execution_id: $('PE02 Case Webhook').item.json.body.workflow_execution_id,
        workflow_code: 'PE02',
        status: 'success',
        n8n_execution_id: $execution.id,
        contract_version: 'workflow.result.v1',
        request_id: $('PE02 Case Webhook').item.json.body.request_id || null,
        plan_id: $('PE02 Case Webhook').item.json.body.plan_id || null,
        task_id: $('PE02 Case Webhook').item.json.body.task_id || null,
        parent_workflow_execution_id: $('PE02 Case Webhook').item.json.body.parent_workflow_execution_id || null,
        organization_id: $('PE02 Case Webhook').item.json.body.organization_id,
        conversation_id: $('PE02 Case Webhook').item.json.body.conversation_id || null,
        case_id: $('PE02 Case Webhook').item.json.body.case_id || null,
        idempotency_key: $('PE02 Case Webhook').item.json.body.idempotency_key || $('PE02 Case Webhook').item.json.body.request_id || ('pe02-callback:' + $execution.id),
        output_data: {
          decision: { ...$('PE02 · Normalize analysis').item.json.decision, decision_id: $('PE02 Case Webhook').item.json.body.decision_id || null },
          provider: $('PE02 · Normalize analysis').item.json.provider,
          model: $('PE02 · Normalize analysis').item.json.model,
        },
        error_data: {},
      }) }}`),
      options: {},
    },
    credentials: { httpHeaderAuth: { id: 'Pc04UURgPB7W4Fuf', name: 'Header Auth account' } },
  },
});

const failCallback = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.5,
  config: {
    name: 'PE02 · Fail callback workflow-bridge',
    position: [520, 260],
    executeOnce: true,
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/workflow-bridge',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendHeaders: true,
      headerParameters: { parameters: [] },
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr(`{{ JSON.stringify({
        workflow_execution_id: $('PE02 Case Webhook').item.json.body.workflow_execution_id,
        workflow_code: 'PE02',
        status: 'failed',
        n8n_execution_id: $execution.id,
        organization_id: $('PE02 Case Webhook').item.json.body.organization_id,
        case_id: $('PE02 Case Webhook').item.json.body.case_id || null,
        conversation_id: $('PE02 Case Webhook').item.json.body.conversation_id || null,
        idempotency_key: ($('PE02 Case Webhook').item.json.body.idempotency_key || 'pe02') + ':failed',
        output_data: {},
        error_data: { code: 'ANALYSIS_PROVIDERS_FAILED', message: 'Anthropic y OpenAI fallaron al generar el analisis del caso.' },
      }) }}`),
      options: {},
    },
    credentials: { httpHeaderAuth: { id: 'Pc04UURgPB7W4Fuf', name: 'Header Auth account' } },
  },
});

const respondWebhook = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'Respond PE02',
    position: [780, 0],
    executeOnce: true,
    parameters: {
      respondWith: 'json',
      responseBody: expr('{{ JSON.stringify({ accepted: true, workflow_code: "PE02" }) }}'),
      options: {},
    },
  },
});

export default workflow('pe02-case-analysis', 'PE02 · Case Analysis · Supabase')
  .add(caseWebhook)
  .to(validateInput)
  .to(loadEmails)
  .to(loadFollowUps)
  .to(loadApprovals)
  .to(loadDrafts)
  .to(loadExecutions)
  .to(loadEvents)
  .to(buildContext)
  .to(anthropicGenerate)
  .to(normalizeAnalysis)
  .to(recordEvent)
  .to(callbackSuccess)
  .to(respondWebhook)
  .add(anthropicGenerate.onError(openaiFallback.to(normalizeAnalysis)))
  .add(openaiFallback.onError(failCallback.to(respondWebhook)))
  .group('Contexto del caso', [loadEmails, loadFollowUps, loadApprovals, loadDrafts, loadExecutions, loadEvents, buildContext], {
    description: 'Emails, seguimientos, aprobaciones, borradores, ejecuciones y eventos del caso',
  });
