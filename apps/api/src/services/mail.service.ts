interface SendMailInput {
  to: string;
  subject: string;
  html: string;
  text?: string;
}

export async function sendMail(input: SendMailInput): Promise<void> {
  // Email delivery provider is intentionally disabled in this environment.
  // Keep non-blocking behavior so auth and wallet flows continue to work.
  console.info('[Mail] Skipped outbound email send', {
    to: input.to,
    subject: input.subject,
    hasText: Boolean(input.text),
    htmlLength: input.html.length,
  });
}
