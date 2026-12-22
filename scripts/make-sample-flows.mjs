// Writes the sample contact flows. The names and data are made up.
import { writeFileSync } from 'node:fs';
const root = new URL('../samples/', import.meta.url);
const A = (Identifier, Type, Parameters, NextAction, Errors = {}, Conditions = {}) => ({ Identifier, Type, Parameters, Transitions: { ...(NextAction ? { NextAction } : {}), Errors: Object.entries(Errors).map(([ErrorType, NextAction]) => ({ NextAction, ErrorType })), Conditions: Object.entries(Conditions).map(([v, NextAction]) => ({ NextAction, Condition: { Operator: 'Equals', Operands: [v] } })) } });
const flow = (p, name, StartAction, Actions) => writeFileSync(new URL(p, root), JSON.stringify({ Version: '2019-10-30', StartAction, Metadata: { name }, Actions }, null, 2) + '\n');
const N = 'NoMatchingError', C = 'NoMatchingCondition', T = 'InputTimeLimitExceeded', Q = 'QueueAtCapacity';
const say = (id, Text, next, err) => A(id, 'MessageParticipant', { Text }, next, err ? { [N]: err } : {});
const old = f => `arn:aws:lambda:us-east-1:111122223333:function:${f}`;
const lam = (id, arn, s, next, err) => A(id, 'InvokeLambdaFunction', { LambdaFunctionARN: arn, InvocationTimeLimitSeconds: String(s), ResponseValidation: { ResponseType: 'STRING_MAP' } }, next, err ? { [N]: err } : {});

flow('before/flows/master-chat-flow.json', 'master-chat-flow', 'welcome', [
  say('welcome', 'Welcome to Harbor Health chat.', 'get-config', 'end'),
  lam('get-config', old('queue-resolver'), 8, 'get-hours', 'end'),
  lam('get-hours', old('hours-resolver'), 8, 'get-wait-time', 'end'),
  lam('get-wait-time', old('wait-time-resolver'), 12, 'save-member'),
  A('save-member', 'UpdateContactAttributes', { Attributes: { memberId: '$.External.memberId', dateOfBirth: '$.External.dob', line_of_business: '$.External.lob' }, TargetContact: 'Current' }, 'ask-bot', { [N]: 'ask-bot' }),
  A('ask-bot', 'ConnectParticipantWithLexBot', { Text: 'How can I help today?', LexBot: { Name: 'HarborHelper', Region: 'us-east-1', Alias: 'prod' } }, 'route-by-intent', { [N]: 'ask-bot', [C]: 'route-by-intent' }, { Agent: 'route-by-intent' }),
  A('route-by-intent', 'Compare', { ComparisonValue: '$.External.queues[0]' }, null, {}, { claims: 'set-queue', benefits: 'set-queue' }),
  A('set-queue', 'UpdateContactTargetQueue', { QueueId: '$.External.queueArn' }, 'transfer', { [N]: 'transfer' }),
  A('transfer', 'TransferContactToQueue', {}, null, { [N]: 'end' }),
  A('voice-check', 'CheckVoiceId', {}, 'transfer', { [N]: 'transfer' }),
  A('end', 'DisconnectParticipant', {}),
]);
flow('before/flows/after-hours-flow.json', 'after-hours-flow', 'closed', [
  say('closed', 'We are closed now.', 'get-config', 'end'),
  lam('get-config', old('queue-resolver'), 8, 'offer', 'end'),
  A('offer', 'GetParticipantInput', { Text: 'Reply 1 to leave a message.', StoreInput: 'False', InputTimeLimitSeconds: '60' }, 'end', { [N]: 'end' }, { 1: 'end' }),
  A('end', 'DisconnectParticipant', {}),
]);

flow('after/flows/master-chat-flow.json', 'master-chat-flow', 'log-on', [
  A('log-on', 'UpdateFlowLoggingBehavior', { FlowLoggingBehavior: 'Enabled' }, 'set-event-flows'),
  A('set-event-flows', 'UpdateContactEventHooks', { EventHooks: { CustomerQueue: '${customer_queue_flow_arn}', CustomerRemaining: '${disconnect_flow_arn}' } }, 'welcome', { [N]: 'welcome' }),
  say('welcome', 'Welcome to Harbor Health chat.', 'check-hours', 'check-hours'),
  A('check-hours', 'CheckHoursOfOperation', { HoursOfOperationId: '${hours_arn}' }, 'resolve-route', { [N]: 'resolve-route' }, { True: 'resolve-route', False: 'closed-message' }),
  lam('resolve-route', '${queue_resolver_arn}', 4, 'save-route', 'sorry'),
  A('save-route', 'UpdateContactAttributes', { Attributes: { lobCode: '$.External.lobCode', routeReason: '$.External.routeReason' }, TargetContact: 'Current' }, 'ask-bot', { [N]: 'ask-bot' }),
  A('ask-bot', 'ConnectParticipantWithLexBot', { Text: 'How can I help today?', LexV2Bot: { AliasArn: '${lex_bot_alias_arn}' } }, 'set-queue', { [N]: 'set-queue', [C]: 'set-queue' }, { Agent: 'set-queue' }),
  A('set-queue', 'UpdateContactTargetQueue', { QueueId: '$.External.queueArn' }, 'transfer', { [N]: 'sorry' }),
  say('sorry', 'We could not find your usual team, so we are connecting you to our main team.', 'safe-default', 'safe-default'),
  A('safe-default', 'UpdateContactTargetQueue', { QueueId: '${default_queue_arn}' }, 'transfer', { [N]: 'call-us' }),
  A('transfer', 'TransferContactToQueue', {}, 'call-us', { [Q]: 'busy-message', [N]: 'call-us' }),
  say('busy-message', 'All our agents are busy and the queue is full.', 'call-us', 'call-us'),
  say('closed-message', 'Our chat team is away until 8 am Central Time.', 'call-us', 'call-us'),
  say('call-us', 'Please call the number on the back of your card and we will help you.', 'end', 'end'),
  A('end', 'DisconnectParticipant', {}),
]);
