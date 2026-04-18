import { resolveGhsProvider } from './ghs';
import { resolveKesProvider } from './kes';
import { resolveNgnProvider } from './ngn';
import { resolveUgxProvider } from './ugx';
import type {
  PayoutCorridor,
  PayoutCountryCode,
  PayoutCurrency,
  PayoutProviderResolution,
} from './types';

const CURRENCY_TO_COUNTRY: Record<PayoutCurrency, PayoutCountryCode> = {
  NGN: 'NG',
  UGX: 'UG',
  KES: 'KE',
  GHS: 'GH',
};

export function resolvePayoutCorridor(currency: string, countryCode: string): PayoutCorridor {
  const normalizedCurrency = currency.trim().toUpperCase() as PayoutCurrency;
  const normalizedCountryCode = countryCode.trim().toUpperCase() as PayoutCountryCode;

  const expectedCountry = CURRENCY_TO_COUNTRY[normalizedCurrency];
  if (!expectedCountry) {
    throw new Error('UNSUPPORTED_CURRENCY');
  }

  if (normalizedCountryCode !== expectedCountry) {
    throw new Error('COUNTRY_CURRENCY_MISMATCH');
  }

  return {
    currency: normalizedCurrency,
    countryCode: normalizedCountryCode,
  };
}

export function resolvePayoutProvider(currency: string, countryCode: string): PayoutProviderResolution {
  const corridor = resolvePayoutCorridor(currency, countryCode);

  const provider =
    corridor.currency === 'NGN'
      ? resolveNgnProvider()
      : corridor.currency === 'UGX'
        ? resolveUgxProvider()
        : corridor.currency === 'KES'
          ? resolveKesProvider()
          : resolveGhsProvider();

  if (!provider) {
    return {
      supported: false,
      corridor,
      message: `Bank payouts are not yet configured for ${corridor.currency}`,
    };
  }

  return {
    supported: true,
    corridor,
    provider,
  };
}
