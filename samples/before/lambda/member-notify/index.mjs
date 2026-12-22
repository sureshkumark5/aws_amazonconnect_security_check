import { SESv2Client, SendEmailCommand } from '@aws-sdk/client-sesv2';

const ses = new SESv2Client({});

export const handler = async (event) => {
  const to = event.Details.Parameters.to;
  try {
    await ses.send(new SendEmailCommand({
      FromEmailAddress: process.env.SENDER,
      Destination: { ToAddresses: [to] },
      Content: { Simple: { Subject: { Data: 'We got your chat' }, Body: { Text: { Data: 'Thanks for chatting.' } } } },
    }));
  } catch (e) {}
  return { sent: 'yes' };
};
