// ORQ02 · Deterministic Dispatcher for the PE08 v5 executive assistant.
// No LLM: validates the assistant's proposed plan shape and forwards it to
// workflow-bridge submit_assistant_plan, which owns routing, approvals and idempotency.
import { workflow, node, trigger, newCredential } from '@n8n/workflow-sdk';

const validateCode = `const body = $input.first().json.body || {};
const parentCode = body.parent_workflow_code;
if (!['PE08', 'PE13'].includes(parentCode)) throw new Error('ORQ02_PARENT_NOT_ALLOWED');
if (body.source_channel && body.source_channel !== 'dashboard') throw new Error('ORQ02_DASHBOARD_ONLY');
if (!body.organization_id || !body.conversation_id || !body.parent_workflow_execution_id || !body.request_id || !body.user_id) throw new Error('ORQ02_INVALID_ENVELOPE');
const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
if (parentCode === 'PE13' && !uuidRe.test(String(body.case_id || ''))) throw new Error('ORQ02_CASE_REQUIRED');
const caseActions = new Set(['analyze_case', 'delegate_case', 'schedule_follow_up', 'resolve_case', 'close_case', 'link_emails_to_case', 'create_email_draft', 'send_email', 'analyze_documents', 'create_document', 'schedule_meeting', 'update_meeting', 'cancel_meeting']);
const plan = body.plan && typeof body.plan === 'object' ? body.plan : {};
const tasks = Array.isArray(plan.tasks) ? plan.tasks : [];
if (!tasks.length || tasks.length > 10) throw new Error('ORQ02_PLAN_TASK_LIMIT');
for (let index = 0; index < tasks.length; index += 1) {
  const task = tasks[index];
  if (!task || typeof task !== 'object' || typeof task.action_type !== 'string') throw new Error('ORQ02_INVALID_TASK_' + (index + 1));
  if ('workflow_code' in task) throw new Error('ORQ02_WORKFLOW_CODE_NOT_ALLOWED_' + (index + 1));
  if ('confirmed' in task || 'explicit_order' in task || 'confirmation_challenge' in task) throw new Error('ORQ02_AUTHORITY_FLAGS_NOT_ALLOWED_' + (index + 1));
  const inputData = task.input_data && typeof task.input_data === 'object' ? task.input_data : {};
  if ('workflow_code' in inputData) throw new Error('ORQ02_WORKFLOW_CODE_NOT_ALLOWED_' + (index + 1));
  if ('confirmed' in inputData || 'explicit_order' in inputData || 'confirmation_challenge' in inputData) throw new Error('ORQ02_AUTHORITY_FLAGS_NOT_ALLOWED_' + (index + 1));
  if (parentCode === 'PE13') {
    if (!caseActions.has(task.action_type)) throw new Error('ORQ02_CASE_ACTION_NOT_ALLOWED_' + (index + 1));
    if (inputData.case_id && inputData.case_id !== body.case_id) throw new Error('ORQ02_CASE_SCOPE_MISMATCH_' + (index + 1));
    task.input_data = { ...inputData, case_id: body.case_id };
  }
}
const normalizedTasks = tasks.map((task, index) => ({
  task_id: typeof task.task_id === 'string' && task.task_id ? task.task_id : 't' + (index + 1),
  action_type: task.action_type,
  input_data: task.input_data && typeof task.input_data === 'object' ? task.input_data : {},
  depends_on: Array.isArray(task.depends_on) ? task.depends_on.filter((d) => typeof d === 'string') : []
}));
return [{ json: {
  organization_id: body.organization_id,
  user_id: body.user_id,
  conversation_id: body.conversation_id,
  case_id: body.case_id || null,
  request_id: body.request_id,
  parent_workflow_execution_id: body.parent_workflow_execution_id,
  source_channel: body.source_channel || 'dashboard',
  content: typeof body.content === 'string' ? body.content : '',
  plan: { intent_kind: typeof plan.intent_kind === 'string' && plan.intent_kind ? plan.intent_kind : 'assistant_actions', tasks: normalizedTasks }
} }];`;

const webhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'ORQ02 Dispatcher Webhook',
    parameters: {
      httpMethod: 'POST',
      path: 'prologistica-orq02',
      authentication: 'headerAuth',
      responseMode: 'responseNode',
      options: {}
    },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') }
  }
});

const validate = node({
  type: 'n8n-nodes-base.code',
  version: 2,
  config: {
    name: 'ORQ02 Validate Plan Shape',
    parameters: { mode: 'runOnceForAllItems', jsCode: validateCode }
  }
});

const dispatch = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.5,
  config: {
    name: 'Dispatch to workflow-bridge',
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/workflow-bridge',
      authentication: 'genericCredentialType',
      genericAuthType: 'httpHeaderAuth',
      sendBody: true,
      specifyBody: 'json',
      jsonBody: "={{ JSON.stringify({ operation: 'submit_assistant_plan', organization_id: $json.organization_id, user_id: $json.user_id, conversation_id: $json.conversation_id, case_id: $json.case_id, request_id: $json.request_id, parent_workflow_execution_id: $json.parent_workflow_execution_id, source_channel: $json.source_channel, content: $json.content, plan: $json.plan }) }}",
      options: {
        response: {
          response: {
            fullResponse: true,
            neverError: true
          }
        }
      }
    },
    credentials: { httpHeaderAuth: newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf') }
  }
});

const respond = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'Respond ORQ02',
    parameters: {
      respondWith: 'json',
      responseBody: "={{ JSON.stringify({ accepted: $json.statusCode < 400, workflow_code: 'ORQ02', status_code: $json.statusCode, result: $json.body || null }) }}",
      options: {
        responseCode: '={{ $json.statusCode || 200 }}'
      }
    }
  }
});

export default workflow('orq02-deterministic-dispatcher', 'ORQ02 · Assistant Plan Dispatcher · Supabase')
  .add(webhook)
  .to(validate)
  .to(dispatch)
  .to(respond)
  .group('Despacho', [validate, dispatch, respond], {
    description: 'Valida la forma del plan y lo entrega a workflow-bridge submit_assistant_plan'
  });
