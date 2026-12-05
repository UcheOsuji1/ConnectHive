import { Resend } from 'resend';

const mailbox = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const tunnelHost = /^[a-z0-9-]+\.(?:ngrok-free\.(?:dev|app)|ngrok\.(?:app|io))$/i;

export function createDevEmail(config, createProvider = (key) => new Resend(key)) {
  const recipient = config.MOBILE_DEV_EMAIL_RECIPIENT;
  if (!recipient || !mailbox.test(recipient) || recipient !== recipient.toLowerCase()) {
    throw new Error('Development email requires one approved lowercase recipient address.');
  }

  const from = config.EMAIL_FROM;
  const sender = from?.match(/^[^<>\r\n]+ <([^<>\r\n]+)>$/)?.[1] ?? from;
  if (!sender || !mailbox.test(sender) || !config.RESEND_API_KEY?.trim()) {
    throw new Error('Development email requires an approved sender and sending key.');
  }

  const origin = config.MOBILE_DEV_EMAIL_CLIENT_URL;
  const url = URL.parse(origin ?? '');
  if (!url || url.protocol !== 'https:' || url.origin !== origin || url.port || !tunnelHost.test(url.hostname)) {
    throw new Error('Development email requires the approved HTTPS ngrok origin.');
  }

  const provider = createProvider(config.RESEND_API_KEY);
  const transport = {
    emails: {
      async send(message) {
        if (message.to !== recipient || message.cc != null || message.bcc != null) {
          throw new Error('Development email recipient is not allowlisted.');
        }
        try {
          const result = await provider.emails.send({ ...message, from });
          if (!result || result.error) throw new Error();
          return result;
        } catch {
          throw new Error('Development email delivery failed.');
        }
      },
    },
  };
  return { origin, transport };
}
