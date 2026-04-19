const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'JWT_SECRET',
  'INTERSWITCH_CLIENT_ID',
  'INTERSWITCH_BASE_URL',
  'INTERSWITCH_PAYMENT_URL',
  'INTERSWITCH_MERCHANT_CODE',
  'INTERSWITCH_PAY_ITEM_ID',
  'CLIENT_URL',
  'FRONTEND_URL',
  'BACKEND_URL',
] as const;

const PLACEHOLDER_PREFIXES = ['placeholder-', 'example.invalid'] as const;
const PAYOUT_PROVIDER_ENV_KEYS = [
  'PAYOUT_PROVIDER_NGN',
  'PAYOUT_PROVIDER_UGX',
  'PAYOUT_PROVIDER_KES',
  'PAYOUT_PROVIDER_GHS',
  'PAYOUT_PROVIDER_ZAR',
] as const;
const REQUIRED_INTERSWITCH_TRANSFER_ENV = [
  'INTERSWITCH_TRANSFER_BASE_URL',
  'INTERSWITCH_TRANSFER_INSTITUTIONS_PATH',
  'INTERSWITCH_TRANSFER_NAME_ENQUIRY_PATH',
  'INTERSWITCH_TRANSFER_SINGLE_TRANSFER_PATH',
  'INTERSWITCH_TERMINAL_ID',
  'INTERSWITCH_ENTITY_ID',
  'INTERSWITCH_TRANSFER_SECRET_KEY',
] as const;

function isPlaceholder(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return PLACEHOLDER_PREFIXES.some((prefix) => normalized.includes(prefix));
}

export function validateEnv(): void {
  const hasClientSecret = Boolean(process.env.INTERSWITCH_CLIENT_SECRET || process.env.INTERSWITCH_SECRET_KEY);
  const missing: string[] = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
  const placeholder: string[] = REQUIRED_ENV_VARS.filter((key) => {
    const value = process.env[key];
    return value ? isPlaceholder(value) : false;
  });

  if (!hasClientSecret) {
    missing.push('INTERSWITCH_CLIENT_SECRET|INTERSWITCH_SECRET_KEY');
  }

  if (missing.length > 0 || placeholder.length > 0) {
    const details = [
      missing.length > 0 ? `missing: ${missing.join(', ')}` : '',
      placeholder.length > 0 ? `placeholder: ${placeholder.join(', ')}` : '',
    ]
      .filter(Boolean)
      .join(' | ');

    console.error(`[FATAL] Invalid environment configuration (${details})`);
    process.exit(1);
  }

  const usesInterswitchPayouts = PAYOUT_PROVIDER_ENV_KEYS.some(
    (key) => (process.env[key] || '').trim().toLowerCase() === 'interswitch'
  );
  if (usesInterswitchPayouts) {
    const missingTransferConfig = REQUIRED_INTERSWITCH_TRANSFER_ENV.filter((key) => !process.env[key]);
    const placeholderTransferConfig = REQUIRED_INTERSWITCH_TRANSFER_ENV.filter((key) => {
      const value = process.env[key];
      return value ? isPlaceholder(value) : false;
    });

    if (missingTransferConfig.length > 0 || placeholderTransferConfig.length > 0) {
      const details = [
        missingTransferConfig.length > 0 ? `missing transfer config: ${missingTransferConfig.join(', ')}` : '',
        placeholderTransferConfig.length > 0
          ? `placeholder transfer config: ${placeholderTransferConfig.join(', ')}`
          : '',
      ]
        .filter(Boolean)
        .join(' | ');
      console.error(`[FATAL] Invalid Interswitch payout configuration (${details})`);
      process.exit(1);
    }
  }

  console.log('[ENV] Required environment variables are present');
}
