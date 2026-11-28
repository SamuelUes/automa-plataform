import { workflow, node, trigger, newCredential, expr } from '@n8n/workflow-sdk';

const schedule = trigger({
  type: 'n8n-nodes-base.scheduleTrigger',
  version: 1.4,
  config: {
    name: 'ECP Schedule · 00/06/12/18 UTC',
    position: [-224, 0],
    parameters: {
      rule: { interval: [{ field: 'cronExpression', expression: '0 0,6,12,18 * * *' }] },
    },
  },
});

const planCases = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.3,
  config: {
    name: 'HTTP · Plan email cases',
    position: [96, 0],
    retryOnFail: true,
    maxTries: 3,
    waitBetweenTries: 5000,
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/email-case-planner',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: expr(`{{ JSON.stringify({ operation: 'plan_cases' }) }}`),
      options: { timeout: 120000 },
    },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') },
  },
});

export default workflow('email-case-planner', 'Email Case Planner · Supabase', {
  executionOrder: 'v1',
  errorWorkflow: 'lrb5WaELPE9dmkqR',
  timezone: 'UTC',
  binaryMode: 'separate',
})
  .add(schedule)
  .to(planCases);
