import { workflow, node, trigger, newCredential, expr } from '@n8n/workflow-sdk';

const headerAuth = newCredential('Header Auth account', 'Pc04UURgPB7W4Fuf');
const twilioAuth = newCredential('Twilio account', 'IH4dnh4V8sn2r0bZ');
const webhook = trigger({
  type: 'n8n-nodes-base.webhook',
  version: 2.1,
  config: {
    name: 'PE08 Assistant Webhook',
    parameters: { httpMethod: 'POST', path: 'prologistica-pe08', authentication: 'headerAuth', responseMode: 'responseNode', options: {} },
    credentials: { httpHeaderAuth: headerAuth }
  },
  output: [{ json: { body: { workflow_code: 'PE08', organization_id: '00000000-0000-4000-8000-000000000001', user_id: '00000000-0000-4000-8000-000000000002', conversation_id: '00000000-0000-4000-8000-000000000003', action_type: 'whatsapp_message', input_data: { source_channel: 'whatsapp', from_number: 'whatsapp:+10000000000' } } } }]
});

const routeSend = node({
  type: 'n8n-nodes-base.if',
  version: 2.3,
  config: {
    name: 'Route WhatsApp send command?',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ leftValue: expr('={{ $json.body.action_type }}'), rightValue: 'send_whatsapp', operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and'
      }
    }
  },
  output: [{ json: { body: { action_type: 'whatsapp_message', input_data: { source_channel: 'whatsapp' } } } }]
});

const sendWhatsApp = node({
  type: 'n8n-nodes-base.twilio',
  version: 1,
  config: {
    name: 'Twilio · Send WhatsApp response',
    parameters: {
      resource: 'sms', operation: 'send', from: '+14155238886',
      to: expr("={{ String($('PE08 Assistant Webhook').first().json.body.input_data.to_number || '').replace(/^whatsapp:/i, '') }}"),
      toWhatsapp: true,
      message: expr("={{ $('PE08 Assistant Webhook').first().json.body.input_data.message || '' }}"),
      options: {}
    },
    credentials: { twilioApi: twilioAuth }
  },
  output: [{ json: { sid: 'SM00000000000000000000000000000000' } }]
});

const forwardV5 = node({
  type: 'n8n-nodes-base.httpRequest',
  version: 4.5,
  config: {
    name: 'Forward PE08 v5 turn',
    parameters: {
      method: 'POST',
      url: 'https://n8n.impulsatec.digital/webhook/prologistica-pe08-assistant',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendBody: true, specifyBody: 'json',
      jsonBody: expr("={{ JSON.stringify($('PE08 Assistant Webhook').first().json.body) }}"),
      options: { timeout: 20000 }
    },
    credentials: { httpHeaderAuth: headerAuth }
  },
  output: [{ json: { accepted: true, workflow_code: 'PE08' } }]
});

const respond = node({
  type: 'n8n-nodes-base.respondToWebhook',
  version: 1.5,
  config: {
    name: 'Respond PE08',
    parameters: { respondWith: 'json', responseBody: expr("={{ JSON.stringify({ accepted: true, workflow_code: 'PE08' }) }}"), options: {} }
  },
  output: [{ json: { accepted: true, workflow_code: 'PE08' } }]
});

const routeTimer = node({
  type: 'n8n-nodes-base.if',
  version: 2.2,
  config: {
    name: 'PE08 · Route inactivity timer',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ leftValue: expr("={{ $('PE08 Assistant Webhook').item.json.body.input_data.source_channel || $('PE08 Assistant Webhook').item.json.body.input_data.channel }}"), rightValue: 'whatsapp', operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and'
      }
    }
  },
  output: [{ json: { body: { input_data: { source_channel: 'whatsapp' } } } }]
});

const whatsappWait = node({
  type: 'n8n-nodes-base.wait', version: 1.1,
  config: { name: 'PE08 · WhatsApp inactivity timer', parameters: { amount: 15, unit: 'minutes' } },
  output: [{ json: { waited: true } }]
});
const inactivityWait = node({
  type: 'n8n-nodes-base.wait', version: 1.1,
  config: { name: 'PE08 · Inactivity timer', parameters: { amount: 15, unit: 'minutes' } },
  output: [{ json: { waited: true } }]
});

const pauseIfInactive = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'PE08 · Pause if inactive',
    parameters: {
      method: 'POST',
      url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/conversation-control',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
      sendHeaders: true, headerParameters: { parameters: [] }, sendBody: true, specifyBody: 'json',
      jsonBody: expr("={{ JSON.stringify({ operation: 'pause_if_inactive', conversation_id: $('PE08 Assistant Webhook').first().json.body.conversation_id, organization_id: $('PE08 Assistant Webhook').first().json.body.organization_id, timer_id: $('PE08 Assistant Webhook').first().json.body.input_data?.inactivity_timer_id, expected_generation: $('PE08 Assistant Webhook').first().json.body.input_data?.inactivity_generation, expected_last_activity_at: $('PE08 Assistant Webhook').first().json.body.input_data?.last_activity_at }) }}"),
      options: { timeout: 10000 }
    },
    credentials: { httpHeaderAuth: headerAuth }
  },
  output: [{ json: { conversation: { paused_at: '2026-10-04T00:00:00.000Z' } } }]
});

const whatsappPaused = node({
  type: 'n8n-nodes-base.if',
  version: 2.2,
  config: {
    name: 'PE08 · WhatsApp paused?',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ leftValue: expr("={{ $('PE08 Assistant Webhook').item.json.body.input_data.source_channel || $('PE08 Assistant Webhook').item.json.body.input_data.channel }}"), rightValue: 'whatsapp', operator: { type: 'string', operation: 'equals' } }],
        combinator: 'and'
      }
    }
  },
  output: [{ json: { body: { input_data: { source_channel: 'whatsapp', from_number: 'whatsapp:+10000000000' } } } }]
});

const pauseNotice = node({
  type: 'n8n-nodes-base.twilio', version: 1,
  config: {
    name: 'PE08 · Send pause notice',
    parameters: {
      from: '+14155238886',
      to: expr("={{ String($('PE08 Assistant Webhook').item.json.body.input_data.from_number || '').replace(/^whatsapp:/i, '') }}"),
      toWhatsapp: true,
      message: 'La conversación quedará en pausa hasta que envíes otro mensaje. Si no recibimos respuesta en 8 horas, se marcará como finalizada.',
      options: {}
    },
    credentials: { twilioApi: twilioAuth }
  },
  output: [{ json: { sid: 'SM00000000000000000000000000000000' } }]
});

const closeWait = node({
  type: 'n8n-nodes-base.wait', version: 1.1,
  config: { name: 'PE08 · WhatsApp close timer', parameters: { amount: 8, unit: 'hours' } },
  output: [{ json: { waited: true } }]
});
const closeIfNoReply = node({
  type: 'n8n-nodes-base.httpRequest', version: 4.2,
  config: {
    name: 'PE08 · Close if no reply',
    parameters: {
      method: 'POST', url: 'https://aqackcsunogyyyhclixh.supabase.co/functions/v1/conversation-control',
      authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth', sendBody: true, specifyBody: 'json',
      jsonBody: expr("={{ JSON.stringify({ operation: 'close', conversation_id: $('PE08 Assistant Webhook').item.json.body.conversation_id, organization_id: $('PE08 Assistant Webhook').item.json.body.organization_id, expected_paused_at: $('PE08 · Pause if inactive').item.json.conversation?.paused_at || null }) }}"),
      options: { timeout: 10000 }
    },
    credentials: { httpHeaderAuth: headerAuth }
  },
  output: [{ json: { closed: true } }]
});
const closedByInactivity = node({
  type: 'n8n-nodes-base.if',
  version: 2.2,
  config: {
    name: 'PE08 · Closed by inactivity?',
    parameters: {
      conditions: {
        options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 },
        conditions: [{ leftValue: expr('={{ $json.closed }}'), rightValue: true, operator: { type: 'boolean', operation: 'true' } }],
        combinator: 'and'
      }
    }
  },
  output: [{ json: { closed: true } }]
});
const finalNotice = node({
  type: 'n8n-nodes-base.twilio', version: 1,
  config: {
    name: 'PE08 · Send final notice',
    parameters: {
      from: '+14155238886',
      to: expr("={{ String($('PE08 Assistant Webhook').item.json.body.input_data.from_number || '').replace(/^whatsapp:/i, '') }}"),
      toWhatsapp: true,
      message: 'La conversación se ha marcado como finalizada por falta de actividad. Puedes iniciar una nueva conversación cuando lo necesites.',
      options: {}
    },
    credentials: { twilioApi: twilioAuth }
  },
  output: [{ json: { sid: 'SM00000000000000000000000000000000' } }]
});

export default workflow('BuFaP3nCOrFNV0Wt', 'PE08 · Whatsapp Assistant · Supabase', {
  executionOrder: 'v1',
  errorWorkflow: 'lrb5WaELPE9dmkqR'
})
  .add(webhook.to(routeSend))
  .add(routeSend.output(0).to(sendWhatsApp.to(respond)))
  .add(routeSend.output(1).to(forwardV5))
  .add(routeSend.output(1).to(routeTimer))
  .add(forwardV5.to(respond))
  .add(routeTimer.output(0).to(whatsappWait.to(pauseIfInactive)))
  .add(routeTimer.output(1).to(inactivityWait.to(pauseIfInactive)))
  .add(pauseIfInactive.to(whatsappPaused))
  .add(whatsappPaused.output(0).to(pauseNotice.to(closeWait.to(closeIfNoReply.to(closedByInactivity)))))
  .add(closedByInactivity.output(0).to(finalNotice))
  .group('Respuesta directa Twilio', [sendWhatsApp], { description: 'Envía por Twilio las respuestas de entrega directa de WhatsApp.' })
  .group('Adaptador a PE08 v5', [forwardV5], { description: 'Reenvía el turno de WhatsApp al runtime compartido de PE08 v5.' })
  .group('Timers de inactividad y cierre', [routeTimer, whatsappWait, inactivityWait, pauseIfInactive, whatsappPaused, pauseNotice, closeWait, closeIfNoReply, closedByInactivity, finalNotice], { description: 'Conserva la pausa tras 15 minutos y el cierre tras 8 horas sin respuesta.' });
