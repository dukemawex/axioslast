const REQUIRED_ENV_VARS = [
  'DATABASE_URL',
  'JWT_SECRET',
  'INTERSWITCH_CLIENT_ID',
  'INTERSWITCH_CLIENT_SECRET',
  'INTERSWITCH_BASE_URL',
  'INTERSWITCH_PAYMENT_URL',
  'INTERSWITCH_MERCHANT_CODE',
  'INTERSWITCH_PAY_ITEM_ID',
  'CLIENT_URL',
] as const;

const PLACEHOLDER_PREFIXES = ['placeholder-', 'example.invalid'] as const;

function isPlaceholder(value: string): boolean {
  const normalized = value.trim().toLowerCase();
  return PLACEHOLDER_PREFIXES.some((prefix) => normalized.includes(prefix));
}

export function validateEnv(): void {
  const missing = REQUIRED_ENV_VARS.filter((key) => !process.env[key]);
  const placeholder = REQUIRED_ENV_VARS.filter((key) => {
    const value = process.env[key];
    return value ? isPlaceholder(value) : false;
  });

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

  console.log('[ENV] Required environment variables are present');
}
