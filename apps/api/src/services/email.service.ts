import { env } from '../config/env';
import { sendMail } from './mail.service';

async function sendTemplatedEmail(options: {
  to: string;
  subject: string;
  html: string;
  text?: string;
}): Promise<void> {
  await sendMail(options);
}

export async function sendEmailOTP(
  to: string,
  firstName: string,
  otp: string,
  verificationLink?: string
): Promise<void> {
  const subject = 'Your Axios Pay verification code';
  await sendTemplatedEmail({
    to,
    subject,
    html: `
      <div style="font-family: DM Sans, Arial, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px; background: #FDF8F3;">
        <h1 style="color: #1A2332; font-family: Georgia, serif; margin-bottom: 8px;">Axios Pay</h1>
        <p style="color: #9AA3AE; font-size: 12px; margin-bottom: 32px;">Cross-Border FX, Unlocked.</p>

        <h2 style="color: #1A2332;">Hi ${firstName}, use this security code</h2>
        <p style="color: #5A6474;">Use this code to continue your Axios Pay action securely.</p>

        ${verificationLink ? `
        <div style="margin: 32px 0;">
          <a href="${verificationLink}"
             style="background: #C8772A; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: bold; font-size: 16px; display: inline-block;">
            Continue
          </a>
          <p style="color: #9AA3AE; font-size: 12px; margin-top: 8px;">
            Or copy this link: <a href="${verificationLink}" style="color: #C8772A;">${verificationLink}</a>
          </p>
        </div>` : ''}

        <p style="color: #5A6474; margin-top: 32px;">Or enter this 6-digit code manually:</p>
        <div style="background: white; border: 2px solid #E5E1DA; border-radius: 12px; padding: 24px; text-align: center; margin: 16px 0;">
          <span style="font-family: monospace; font-size: 40px; letter-spacing: 12px; color: #C8772A; font-weight: bold;">${otp}</span>
        </div>

        <p style="color: #5A6474; font-size: 14px;">This code and link expire in <strong>10 minutes</strong>.</p>
        <p style="color: #5A6474; font-size: 14px;">If you didn't request this action, ignore this email.</p>
        <p style="color: #5A6474; font-size: 14px;">Need help? Email us at <a href="mailto:info@axiospay.space" style="color: #C8772A;">info@axiospay.space</a></p>

        <hr style="border: none; border-top: 1px solid #E5E1DA; margin: 32px 0;">
        <p style="color: #9AA3AE; font-size: 12px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
    text: `Hi ${firstName},\n\nUse this Axios Pay verification code to continue.\n\nYour 6-digit code: ${otp}\n\n${verificationLink ? `Or click this link: ${verificationLink}\n\n` : ''}This code expires in 10 minutes.\n\nIf you didn't request this action, ignore this email.\n\nAxios Pay — info@axiospay.space`,
  });
}

export async function sendWelcomeEmail(to: string, firstName: string): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Welcome to Axios Pay 🎉',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Welcome, ${firstName}! 🎉</h2>
        <p style="color: #5A6474;">Your account is fully verified. You're ready to swap currencies across Africa.</p>
        <div style="background: #C8772A; border-radius: 8px; padding: 16px 24px; display: inline-block; margin: 24px 0;">
          <a href="${env.FRONTEND_URL}/dashboard" style="color: white; text-decoration: none; font-weight: bold;">Go to Dashboard →</a>
        </div>
        <p style="color: #5A6474;">Supported currencies: NGN, UGX, KES, GHS, ZAR</p>
        <p style="color: #5A6474;">Flat fee: 1.5% per swap. No hidden charges.</p>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 40px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendPasswordResetOTP(to: string, firstName: string, otp: string): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Reset your Axios Pay password',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Reset your password</h2>
        <p style="color: #5A6474;">Hi ${firstName}, your password reset code is:</p>
        <div style="background: #FDF3E3; border: 1px solid #E5E1DA; border-radius: 12px; padding: 24px; text-align: center; margin: 24px 0;">
          <span style="font-family: JetBrains Mono, monospace; font-size: 36px; letter-spacing: 8px; color: #C8772A; font-weight: bold;">${otp}</span>
        </div>
        <p style="color: #5A6474;">This code expires in 15 minutes. If you didn't request a password reset, ignore this email.</p>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 40px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendLoginNotificationEmail(
  to: string,
  firstName: string,
  ipAddress: string | undefined,
  userAgent: string | undefined,
  loginAt: Date
): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'New login detected on your Axios Pay account',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Hi ${firstName}, a new login was detected</h2>
        <p style="color: #5A6474;">We noticed a successful login to your account.</p>
        <div style="background: #FDF3E3; border: 1px solid #E5E1DA; border-radius: 12px; padding: 16px; margin: 24px 0;">
          <p style="margin: 0 0 8px; color: #1A2332;"><strong>Time:</strong> ${loginAt.toISOString()}</p>
          <p style="margin: 0 0 8px; color: #1A2332;"><strong>IP address:</strong> ${ipAddress || 'Unknown'}</p>
          <p style="margin: 0; color: #1A2332;"><strong>Device/Browser:</strong> ${userAgent || 'Unknown'}</p>
        </div>
        <div style="background: #C8772A; border-radius: 8px; padding: 16px 24px; display: inline-block; margin: 8px 0 24px;">
          <a href="${env.FRONTEND_URL}" style="color: white; text-decoration: none; font-weight: bold;">Not you? Secure your account immediately</a>
        </div>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 20px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendRateProvidersOutageEmail(to: string, failureDetails: string): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Axios Pay rates provider outage alert',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Rates provider outage detected</h2>
        <p style="color: #5A6474;">All live FX provider attempts failed during refresh.</p>
        <div style="background: #FDF3E3; border: 1px solid #E5E1DA; border-radius: 12px; padding: 16px; margin: 24px 0;">
          <pre style="white-space: pre-wrap; margin: 0; color: #1A2332; font-family: JetBrains Mono, monospace;">${failureDetails}</pre>
        </div>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 20px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendDepositConfirmationEmail(
  to: string,
  firstName: string,
  amount: string
): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Your Axios Pay deposit was successful',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Deposit successful</h2>
        <p style="color: #5A6474;">Your wallet has been credited successfully.</p>
        <div style="background: #FDF3E3; border: 1px solid #E5E1DA; border-radius: 12px; padding: 16px; margin: 24px 0;">
          <p style="margin: 0; color: #1A2332; font-weight: bold;">Deposit of ₦${amount} successful</p>
        </div>
        <div style="background: #C8772A; border-radius: 8px; padding: 16px 24px; display: inline-block; margin: 8px 0 24px;">
          <a href="${env.FRONTEND_URL}/wallet" style="color: white; text-decoration: none; font-weight: bold;">View wallet</a>
        </div>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 20px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendRecurringDepositFailedEmail(to: string, firstName: string): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Your recurring deposit failed',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Recurring deposit failed</h2>
        <p style="color: #5A6474;">Hi ${firstName}, your scheduled recurring deposit could not be processed.</p>
        <p style="color: #5A6474;">Please check your card details and try again from your dashboard.</p>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 20px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}

export async function sendIdentityVerificationSuccessEmail(to: string, firstName: string): Promise<void> {
  await sendTemplatedEmail({
    to,
    subject: 'Identity verified on Axios Pay ✅',
    html: `
      <div style="font-family: DM Sans, sans-serif; max-width: 600px; margin: 0 auto; padding: 40px 20px;">
        <h1 style="color: #1A2332; font-family: Playfair Display, serif;">Axios Pay</h1>
        <h2 style="color: #1A2332;">Hi ${firstName}, your identity is verified</h2>
        <p style="color: #5A6474;">Great news — your identity verification is complete.</p>
        <p style="color: #5A6474;">You now have higher limits and full platform access.</p>
        <div style="background: #C8772A; border-radius: 8px; padding: 16px 24px; display: inline-block; margin: 8px 0 24px;">
          <a href="${env.FRONTEND_URL}/profile/kyc" style="color: white; text-decoration: none; font-weight: bold;">View verification status</a>
        </div>
        <p style="color: #9AA3AE; font-size: 12px; margin-top: 20px;">Axios Pay — Cross-Border FX, Unlocked.</p>
      </div>
    `,
  });
}
