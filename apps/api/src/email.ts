import nodemailer from 'nodemailer';
import type { Locale } from '@sos/shared';
import type { Config } from './config';

export interface Mail {
  to: string;
  subject: string;
  text: string;
  html: string;
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

/** Tagged template that escapes every interpolation. The only way email HTML is built. */
export const html = (parts: TemplateStringsArray, ...values: string[]) =>
  parts.reduce((out, part, i) => out + part + (i < values.length ? values[i]!.replace(/[&<>"']/g, (c) => ESCAPES[c]!) : ''), '');

export function verificationMail(to: string, name: string, link: string, locale: Locale): Mail {
  const bg = locale === 'bg';
  const subject = bg ? 'Потвърдете имейла си в SOS Животни' : 'Verify your SOS Animal email';
  const hello = bg ? 'Здравейте,' : 'Hello';
  const body = bg ? 'Потвърдете имейла си. Линкът е валиден 30 минути.' : 'Confirm your email address. The link is valid for 30 minutes.';
  const action = bg ? 'Потвърди имейла' : 'Verify email';
  const ignore = bg ? 'Ако не сте се регистрирали, пренебрегнете това писмо.' : 'If you did not register, ignore this message.';
  return {
    to,
    subject,
    text: `${hello} ${name}\n\n${body}\n${link}\n\n${ignore}`,
    html: html`<div style="font-family:'IBM Plex Sans',Arial,sans-serif;background:#F3F7F4;color:#122118;padding:32px">
<p>${hello} ${name}</p><p>${body}</p>
<p><a href="${link}" style="background:#1B6B42;color:#FFFFFF;padding:12px 16px;border-radius:8px;text-decoration:none">${action}</a></p>
<p style="color:#666">${ignore}</p></div>`
  };
}

export function createMailer(config: Config['email']) {
  // Development outbox, served at /dev/outbox. Never used in production.
  const outbox: (Mail & { at: string })[] = [];
  const smtp = config.provider === 'smtp' ? nodemailer.createTransport(config.smtpUrl) : null;

  async function send(mail: Mail): Promise<void> {
    if (config.provider === 'console') {
      outbox.unshift({ ...mail, at: new Date().toISOString() });
      outbox.splice(50);
      // Plain console on purpose: the structured logger redacts tokens, and the developer needs the link.
      console.log(`\n[email] to ${mail.to}: ${mail.subject}\n${mail.text}\n`);
    } else if (smtp) {
      await smtp.sendMail({ from: config.from, ...mail });
    } else {
      const response = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${config.resendApiKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({ from: config.from, ...mail }),
        signal: AbortSignal.timeout(10_000)
      });
      if (!response.ok) throw new Error(`Resend responded ${response.status}`);
    }
  }

  return { send, outbox };
}

export type Mailer = ReturnType<typeof createMailer>;
