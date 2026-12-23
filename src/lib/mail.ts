import nodemailer from "nodemailer";

/**
 * Server only. Email goes out through a normal mailbox (SMTP_USER and SMTP_PASS, an app
 * password; Gmail unless SMTP_HOST says otherwise). Without them nothing is sent or asked.
 */
export const mailIsOn = () => Boolean(process.env.SMTP_USER && process.env.SMTP_PASS);

export async function sendMail(mail: { to: string; subject: string; text: string; html: string }): Promise<void> {
  const user = process.env.SMTP_USER;
  const port = Number(process.env.SMTP_PORT || 465);
  const transport = nodemailer.createTransport({
    host: process.env.SMTP_HOST || "smtp.gmail.com",
    port,
    secure: port === 465,
    // Never send the password over an open line; only a server on this machine may do without
    requireTLS: port !== 465 && process.env.SMTP_HOST !== "localhost",
    auth: { user, pass: process.env.SMTP_PASS },
    connectionTimeout: 10_000,
    socketTimeout: 15_000,
  });
  await transport.sendMail({ from: { name: "تاني Tany", address: user! }, ...mail });
}

export const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/** One look for every message: right to left, big text, one button */
export function mailPage(title: string, body: string, button?: { href: string; text: string }): string {
  return `<!doctype html><html lang="ar" dir="rtl"><body style="margin:0;background:#f4eefc;padding:24px 12px;font-family:Tahoma,Arial,sans-serif;color:#2a1140"><div style="max-width:460px;margin:auto;background:#fff;border-radius:24px;padding:28px"><h1 style="margin:0 0 12px;font-size:22px">${escapeHtml(title)}</h1><div style="font-size:16px;line-height:1.7">${body}</div>${
    button
      ? `<p style="margin:24px 0 0"><a href="${escapeHtml(button.href)}" style="display:block;background:#ffc629;color:#2a1140;text-align:center;text-decoration:none;font-weight:bold;font-size:18px;padding:16px;border-radius:999px">${escapeHtml(button.text)}</a></p>`
      : ""
  }</div></body></html>`;
}

/** The address people open the app at, for links in messages. Never taken from the request. */
export const appAddress = () => (process.env.NEXT_PUBLIC_APP_URL?.startsWith("http") ? process.env.NEXT_PUBLIC_APP_URL.replace(/\/+$/, "") : "https://tany-eg.vercel.app");
