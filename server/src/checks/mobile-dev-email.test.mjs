import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createDevEmail } from './mobile-dev-email.mjs';

const config = {
  MOBILE_DEV_EMAIL_RECIPIENT: 'stage-a+iphone@example.invalid',
  MOBILE_DEV_EMAIL_CLIENT_URL: 'https://stage-a.ngrok-free.dev',
  EMAIL_FROM: 'TrueHive Dev <dev@example.invalid>',
  RESEND_API_KEY: 'mock-key',
};

test('invalid development mail settings stop startup before creating a provider', () => {
  const noProvider = () => assert.fail('Provider initialized for invalid configuration');
  for (const key of Object.keys(config)) {
    assert.throws(() => createDevEmail({ ...config, [key]: '' }, noProvider), /Development email requires/);
  }
  for (const origin of [
    'http://stage-a.ngrok-free.dev', 'https://truehive.app',
    'https://stage-a.ngrok-free.dev/verify-email', 'https://stage-a.ngrok-free.dev:443',
    'https://stage-a.ngrok-free.dev.attacker.invalid',
  ]) {
    assert.throws(() => createDevEmail({ ...config, MOBILE_DEV_EMAIL_CLIENT_URL: origin }, noProvider), /HTTPS ngrok origin/);
  }
});

test('only the exact approved recipient reaches Resend through the shared mailer', async () => {
  const sent = [];
  const { origin, transport } = createDevEmail(config, () => ({
    emails: { send: async (message) => { sent.push(message); return { data: { id: 'mock' } }; } },
  }));
  process.env.CLIENT_URL = origin;
  const { setEmailTransport, sendVerificationEmail, sendEmail } = await import('../lib/email.js');
  setEmailTransport(transport);

  const approved = config.MOBILE_DEV_EMAIL_RECIPIENT;
  const denied = 'other@example.invalid';
  for (const to of [denied, [approved, denied], approved.toUpperCase(), `Display <${approved}>`]) {
    await assert.rejects(sendEmail({ to }), /recipient is not allowlisted/);
  }
  for (const field of ['cc', 'bcc']) {
    await assert.rejects(transport.emails.send({ to: approved, [field]: denied }), /recipient is not allowlisted/);
  }
  await assert.rejects(sendVerificationEmail(denied, 'mock-verification'), /recipient is not allowlisted/);
  assert.equal(sent.length, 0);

  await sendVerificationEmail(approved, 'mock-registration');
  await sendVerificationEmail(approved, 'mock-resend');
  assert.equal(sent.length, 2);
  for (const [index, token] of ['mock-registration', 'mock-resend'].entries()) {
    const link = new URL('/verify-email', origin);
    link.searchParams.set('token', token);
    assert.equal(sent[index].from, config.EMAIL_FROM);
    assert.equal(sent[index].to, approved);
    assert.ok(sent[index].text.includes(link.href));
    assert.ok(sent[index].html.includes(`href="${link.href}"`));
  }
});

test('provider failures are surfaced without provider details', async () => {
  for (const send of [
    async () => ({ error: { message: 'private provider detail' } }),
    async () => { throw new Error('private provider detail'); },
  ]) {
    const { transport } = createDevEmail(config, () => ({ emails: { send } }));
    await assert.rejects(transport.emails.send({ to: config.MOBILE_DEV_EMAIL_RECIPIENT }), {
      message: 'Development email delivery failed.',
    });
  }
});
