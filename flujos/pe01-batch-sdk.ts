import { workflow, node, trigger, newCredential, expr } from '@n8n/workflow-sdk';

const normalizeRequestCode = `const request = $input.first().json || {};
const body = request.body && typeof request.body === 'object' ? request.body : request;
const input = body.input_data && typeof body.input_data === 'object' ? body.input_data : {};
const organizationId = body.organization_id || input.organization_id;
const emailIds = Array.isArray(body.email_ids) ? body.email_ids
  : Array.isArray(input.email_ids) ? input.email_ids
  : typeof body.email_id === 'string' ? [body.email_id]
  : typeof input.email_id === 'string' ? [input.email_id]
  : [];
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (!uuidPattern.test(String(organizationId || ''))) throw new Error('PE01_BATCH_ORGANIZATION_ID_INVALID');
if (emailIds.length === 0) return [];
if (emailIds.length > 25) throw new Error('PE01_BATCH_LIMIT_EXCEEDED');
if (emailIds.some((emailId) => typeof emailId !== 'string' || !uuidPattern.test(emailId))) throw new Error('PE01_BATCH_EMAIL_ID_INVALID');
if (new Set(emailIds).size !== emailIds.length) throw new Error('PE01_BATCH_EMAIL_IDS_DUPLICATE');
return emailIds.map((emailId) => ({ json: { email_id: emailId, organization_id: organizationId }, pairedItem: { item: 0 } }));`;

const buildBatchPromptCode = `const emails = $input.all().map((item) => item.json).filter((email) => email && typeof email.id === 'string');
const requestedIds = $('Code · Normalize request').all().map((item) => item.json.email_id);
if (emails.length !== requestedIds.length || requestedIds.some((id) => !emails.some((email) => email.id === id))) {
  throw new Error('PE01_BATCH_EMAIL_LOAD_MISMATCH');
}
const organizations = new Set(emails.map((email) => email.organization_id));
if (organizations.size !== 1) throw new Error('PE01_BATCH_CROSS_ORGANIZATION');
const batch = emails.map((email) => ({
  email_id: email.id,
  subject: email.subject || '',
  body: (email.body_text || '').slice(0, 3000),
}));
return [{ json: { batch: JSON.stringify(batch), email_count: batch.length, organization_id: emails[0].organization_id } }];`;

const splitEvaluationsCode = `const input = $input.first().json || {};
const outputText = Array.isArray(input.output)
  ? input.output.flatMap((entry) => Array.isArray(entry?.content) ? entry.content : [])
    .filter((part) => part && (part.type === 'output_text' || part.type === 'text'))
    .map((part) => typeof part.text === 'string' ? part.text : '').filter(Boolean).join('\\n')
  : '';
const contentText = Array.isArray(input.content)
  ? input.content.filter((part) => part && (part.type === 'text' || part.type === 'output_text'))
    .map((part) => typeof part.text === 'string' ? part.text : '').filter(Boolean).join('\\n')
  : typeof input.content === 'string' ? input.content : '';
const modelText = [input.text, input.output_text, outputText, contentText]
  .find((value) => typeof value === 'string' && value.trim());
if (!modelText) throw new Error('PE01_MODEL_OUTPUT_EMPTY');
const cleaned = String(modelText).replace(/^\\uFEFF/, '').replace(/^\\s*\\x60{3}(?:json)?\\s*/i, '').replace(/\\s*\\x60{3}\\s*$/, '').trim();
let parsed;
try {
  parsed = JSON.parse(cleaned);
} catch {
  throw new Error('PE01_MODEL_OUTPUT_INVALID_JSON');
}
const emails = $('Supabase · Load emails to evaluate').all().map((item) => item.json).filter((email) => email && typeof email.id === 'string');
if (!emails.length) throw new Error('PE01_NO_EMAILS_LOADED');
const rows = Array.isArray(parsed) ? parsed
  : parsed && typeof parsed === 'object' && emails.length === 1 ? [{ ...parsed, email_id: parsed.email_id || emails[0].id }]
  : null;
if (!Array.isArray(rows) || rows.length !== emails.length) throw new Error('PE01_EVALUATION_COUNT_MISMATCH');
const emailById = new Map(emails.map((email) => [email.id, email]));
const resultById = new Map();
for (const row of rows) {
  const emailId = typeof row?.email_id === 'string' ? row.email_id : null;
  if (!emailId || !emailById.has(emailId) || resultById.has(emailId)) throw new Error('PE01_EVALUATION_EMAIL_ID_INVALID');
  resultById.set(emailId, row);
}
if (resultById.size !== emails.length) throw new Error('PE01_EVALUATION_EMAIL_MISSING');
const isOpenAi = Array.isArray(input.output) || typeof input.output_text === 'string';
const provider = isOpenAi ? 'openai' : 'anthropic';
const model = typeof input.model === 'string' ? input.model : isOpenAi ? 'gpt-5.6-luna' : 'claude-haiku-4-5-20251001';
const urgencyMap = { low: 'low', baja: 'low', normal: 'normal', media: 'normal', medium: 'normal', high: 'high', alta: 'high', urgent: 'urgent', urgente: 'urgent', critical: 'critical', 'crítica': 'critical', critica: 'critical' };
const analyzedAt = new Date().toISOString();
return emails.map((email) => {
  const result = resultById.get(email.id);
  const intent = typeof result.intent === 'string' && result.intent.trim() ? result.intent.trim() : 'unknown';
  const summary = typeof result.summary === 'string' ? result.summary.slice(0, 2000) : '';
  const requiresHuman = result.requires_human === true;
  const evaluation = urgencyMap[String(result.urgency || '').toLowerCase()] || 'normal';
  let metadata = email.metadata && typeof email.metadata === 'object' && !Array.isArray(email.metadata) ? email.metadata : {};
  if (typeof email.metadata === 'string') {
    try { metadata = JSON.parse(email.metadata); } catch { metadata = {}; }
  }
  const response = JSON.stringify({ email_id: email.id, intent, urgency: evaluation, summary, requires_human: requiresHuman });
  const subject = email.subject || '';
  const body = (email.body_text || '').slice(0, 8000);
  return { json: {
    email_id: email.id,
    organization_id: email.organization_id,
    case_id: email.case_id || null,
    provider,
    model,
    prompt: JSON.stringify({ email_id: email.id, subject, body: (email.body_text || '').slice(0, 3000) }),
    response,
    evaluation,
    intent,
    requires_human: requiresHuman,
    summary,
    email_subject: subject,
    email_body: body,
    metadata_json: JSON.stringify({ ...metadata, priority: evaluation, ai_analyzed_at: analyzedAt, ai_intent: intent, ai_summary: summary.slice(0, 500), ai_requires_human: requiresHuman }),
  } };
});`;

const webhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'PE01_BATCH Intake Webhook',
    position: [-688, -256],
    parameters: { httpMethod: 'POST', path: 'prologistica-pe01-batch', authentication: 'headerAuth', responseMode: 'responseNode', options: { allowedOrigins: '' } },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') },
  },
});

const respond = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: { name: 'Respond PE01_BATCH', position: [-464, -544], parameters: { respondWith: 'json', responseBody: expr("{{ JSON.stringify({ accepted: true, workflow_code: 'PE01_BATCH', mode: 'email_analysis' }) }}"), options: {} } },
});

const normalizeRequest = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Code · Normalize request', position: [-496, -256], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: normalizeRequestCode } },
});

const loadEmails = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load emails to evaluate',
    position: [-256, -256],
    alwaysOutputData: true,
    parameters: { resource: 'row', operation: 'getAll', tableId: 'emails', returnAll: true, matchType: 'allFilters', filterType: 'manual', filters: { conditions: [
      { keyName: 'id', condition: 'eq', keyValue: expr('{{ $json.email_id }}') },
      { keyName: 'organization_id', condition: 'eq', keyValue: expr('{{ $json.organization_id }}') },
    ] } },
    credentials: { supabaseApi: newCredential('Supabase account', 'yeaLzMdZMmoTErwP') },
  },
});

const buildBatchPrompt = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Code · Build batch prompt', position: [0, -256], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: buildBatchPromptCode } },
});

const anthropic = node({
  type: '@n8n/n8n-nodes-langchain.anthropic',
  version: 1,
  config: {
    name: 'Anthropic · Extract email',
    position: [272, -384],
    onError: 'continueErrorOutput',
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 500,
    parameters: {
      resource: 'text',
      operation: 'message',
      modelId: { __rl: true, value: 'claude-haiku-4-5-20251001', mode: 'list', cachedResultName: 'claude-haiku-4-5-20251001' },
      messages: { values: [{ content: expr('{{ $json.batch }}') }] },
      options: { system: 'You are Pulso’s email analysis component inside a business operations platform. The user message is a JSON array of emails. Analyze every email and return ONLY a valid JSON array with one object per input email, in the same order, with exactly these fields: email_id (copy unchanged), intent, urgency, summary, requires_human. urgency must be one of low, normal, high, urgent, critical. summary must be concise and factual. requires_human must be boolean. Do not invent facts, cases, payments, approvals, or actions. Do not omit emails.', maxTokens: 4096, temperature: 0.3 },
    },
    credentials: { anthropicApi: newCredential('Anthropic account', 'bzHihUrwYleWxqdA') },
  },
});

const openAiFallback = node({
  type: '@n8n/n8n-nodes-langchain.openAi',
  version: 2.3,
  config: {
    name: 'OpenAI · Extract email (fallback)',
    position: [528, -144],
    parameters: {
      resource: 'text',
      operation: 'response',
      modelId: { __rl: true, value: 'gpt-5.6-luna', mode: 'list', cachedResultName: 'GPT-5.6-LUNA' },
      responses: { values: [
        { role: 'system', content: 'You are Pulso’s email analysis component inside a business operations platform. The user message is a JSON array of emails. Analyze every email and return ONLY a valid JSON array with one object per input email, in the same order, with exactly these fields: email_id (copy unchanged), intent, urgency, summary, requires_human. urgency must be one of low, normal, high, urgent, critical. summary must be concise and factual. requires_human must be boolean. Do not invent facts, cases, payments, approvals, or actions. Do not omit emails.' },
        { role: 'user', content: expr(`{{ $('Code · Build batch prompt').first().json.batch }}`) },
      ] },
      builtInTools: {},
      options: { maxTokens: 4096 },
    },
    credentials: { openAiApi: newCredential('OpenAI account', 'FzA4tcnL80Iyr5ll') },
  },
});

const splitEvaluations = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: { name: 'Code · Split evaluations', position: [768, -256], parameters: { mode: 'runOnceForAllItems', language: 'javaScript', jsCode: splitEvaluationsCode } },
});

const saveAiRun = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Save AI run',
    position: [1008, -256],
    parameters: { resource: 'row', operation: 'create', tableId: 'ai_runs', dataToSend: 'defineBelow', fieldsUi: { fieldValues: [
      { fieldId: 'organization_id', fieldValue: expr('{{ $json.organization_id }}') },
      { fieldId: 'provider', fieldValue: expr('{{ $json.provider }}') },
      { fieldId: 'model', fieldValue: expr('{{ $json.model }}') },
      { fieldId: 'prompt', fieldValue: expr('{{ $json.prompt }}') },
      { fieldId: 'response', fieldValue: expr('{{ $json.response }}') },
      { fieldId: 'status', fieldValue: 'success' },
      { fieldId: 'completed_at', fieldValue: expr('{{ $now.toISO() }}') },
    ] } },
    credentials: { supabaseApi: newCredential('Supabase account', 'yeaLzMdZMmoTErwP') },
  },
});

const saveEvaluation = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Save evaluation',
    position: [1248, -256],
    parameters: { resource: 'row', operation: 'create', tableId: 'evaluations', dataToSend: 'defineBelow', fieldsUi: { fieldValues: [
      { fieldId: 'organization_id', fieldValue: expr("{{ $('Code · Split evaluations').item.json.organization_id }}") },
      { fieldId: 'case_id', fieldValue: expr("{{ $('Code · Split evaluations').item.json.case_id }}") },
      { fieldId: 'email_id', fieldValue: expr("{{ $('Code · Split evaluations').item.json.email_id }}") },
      { fieldId: 'evaluation_type', fieldValue: 'email_analysis' },
      { fieldId: 'decision', fieldValue: expr("{{ $('Code · Split evaluations').item.json.intent }}") },
      { fieldId: 'confidence', fieldValue: expr('{{ 0.8 }}') },
      { fieldId: 'priority', fieldValue: expr("{{ $('Code · Split evaluations').item.json.evaluation }}") },
      { fieldId: 'requires_human', fieldValue: expr("{{ $('Code · Split evaluations').item.json.requires_human }}") },
      { fieldId: 'reasoning', fieldValue: expr("{{ $('Code · Split evaluations').item.json.summary }}") },
      { fieldId: 'input_data', fieldValue: expr("{{ JSON.stringify({ subject: $('Code · Split evaluations').item.json.email_subject, body: $('Code · Split evaluations').item.json.email_body }) }}") },
      { fieldId: 'output_data', fieldValue: expr("{{ $('Code · Split evaluations').item.json.response }}") },
    ] } },
    credentials: { supabaseApi: newCredential('Supabase account', 'yeaLzMdZMmoTErwP') },
  },
});

const updateEmail = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Update email evaluation',
    position: [1488, -256],
    parameters: { resource: 'row', operation: 'update', tableId: 'emails', matchType: 'allFilters', filterType: 'manual', filters: { conditions: [
      { keyName: 'id', condition: 'eq', keyValue: expr("{{ $('Code · Split evaluations').item.json.email_id }}") },
      { keyName: 'organization_id', condition: 'eq', keyValue: expr("{{ $('Code · Split evaluations').item.json.organization_id }}") },
    ] }, dataToSend: 'defineBelow', fieldsUi: { fieldValues: [
      { fieldId: 'evaluation', fieldValue: expr("{{ $('Code · Split evaluations').item.json.evaluation }}") },
      { fieldId: 'metadata', fieldValue: expr("{{ $('Code · Split evaluations').item.json.metadata_json }}") },
    ] } },
    credentials: { supabaseApi: newCredential('Supabase account', 'yeaLzMdZMmoTErwP') },
  },
});

const persistEvaluations = saveAiRun.to(saveEvaluation.to(updateEmail));
const splitAndPersist = splitEvaluations.to(persistEvaluations);
const analyzeBatch = anthropic.to(splitAndPersist);
const buildAndAnalyze = buildBatchPrompt.to(analyzeBatch);
const loadAndBuild = loadEmails.to(buildAndAnalyze);
const normalizeAndLoad = normalizeRequest.to(loadAndBuild);

export default workflow('pe01-batch-email-analysis', 'PE01_BATCH · Análisis de correo por lotes · Supabase', {
  executionOrder: 'v1',
  errorWorkflow: 'lrb5WaELPE9dmkqR',
  timezone: 'UTC',
})
  .add(webhook)
  .to(respond)
  .add(webhook)
  .to(normalizeAndLoad)
  .add(anthropic.onError(openAiFallback.to(splitAndPersist)))
  .group('Preparar lote', [normalizeRequest, loadEmails, buildBatchPrompt], { description: 'Valida el lote y carga los correos de una sola organización.' })
  .group('Guardar evaluaciones', [saveAiRun, saveEvaluation, updateEmail], { description: 'Guarda cada ejecución y actualiza su correo correspondiente.' });
