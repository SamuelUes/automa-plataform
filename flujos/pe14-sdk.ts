import { workflow, node, trigger, splitInBatches, nextBatch, newCredential, expr } from '@n8n/workflow-sdk';

const webhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'PE14 Intake Webhook',
    position: [-224, 0],
    parameters: { httpMethod: 'POST', path: 'prologistica-pe14', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') },
  },
});

const schedule = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.4,
  config: { name: 'PE14 Schedule · Every 20 minutes', position: [-224, 144], parameters: { rule: { interval: [{ field: 'minutes', minutesInterval: 50 }] } } },
});

const loadMailboxes = node({
  type: 'n8n-nodes-base.supabase',
  version: 1,
  config: {
    name: 'Supabase · Load active mailboxes',
    position: [224, 0],
    parameters: { resource: 'row', operation: 'getAll', tableId: 'email_connections', returnAll: true, matchType: 'allFilters', filterType: 'manual', filters: { conditions: [{ keyName: 'status', condition: 'eq', keyValue: 'active' }] } },
    credentials: { supabaseApi: newCredential('Supabase account', 'yeaLzMdZMmoTErwP') },
  },
});

const mailboxLoop = splitInBatches({ version: 3, config: { name: 'Loop · Mailboxes', position: [864, -64], parameters: { options: {} } } });

const mailboxIntake = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'HTTP · Mailbox intake',
    position: [1056, 96],
    retryOnFail: true,
    maxTries: 2,
    waitBetweenTries: 1000,
    onError: 'continueRegularOutput',
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/email-sync',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr(`{{ JSON.stringify({ operation: 'intake', connection_id: $('Loop · Mailboxes').item.json.id, organization_id: $('Loop · Mailboxes').item.json.organization_id, idempotency_key: 'intake:' + $execution.id + ':' + $('Loop · Mailboxes').item.json.id }) }}`),
      options: { timeout: 120000 },
    },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') },
  },
});

const evaluateBatch = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'HTTP · Evaluar con PE01_BATCH',
    position: [560, -208],
    parameters: {
      method: 'POST',
      url: 'https://n8n.impulsatec.digital/webhook/prologistica-pe01-batch',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr(`{{ JSON.stringify({ organization_id: $('Loop · Mailboxes').item.json.organization_id, email_ids: $json.email_ids || [], source: 'pe14' }) }}`),
      options: { timeout: 30000 },
    },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') },
  },
});

const respond = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: { name: 'Respond PE14', position: [1360, -112], parameters: { respondWith: 'json', responseBody: expr(`{{ JSON.stringify({ accepted: true, workflow_code: 'PE14' }) }}`), options: {} } },
});

const loopBody = mailboxLoop.onDone(respond).onEachBatch(mailboxIntake.to(nextBatch(mailboxLoop)));
export default workflow('pe14-mailbox-intake', 'PE14 · Mailbox Intake · Supabase', {
  executionOrder: 'v1',
  errorWorkflow: 'lrb5WaELPE9dmkqR',
  timezone: 'UTC',
  binaryMode: 'separate',
})
  .add(webhook)
  .to(loadMailboxes)
  .add(schedule)
  .to(loadMailboxes)
  .to(loopBody)
  .add(mailboxIntake.to(evaluateBatch))
  .add(evaluateBatch.to(nextBatch(mailboxLoop)));
