import { resolveGhsProvider } from './ghs';
import { resolveKesProvider } from './kes';
import { resolveNgnProvider } from './ngn';
import { resolveUgxProvider } from './ugx';
import { resolveZarProvider } from './zar';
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
  ZAR: 'SA',
};

export function resolveTransferCorridor(currency: string, countryCode: string): PayoutCorridor {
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

export function resolveInstitutionProvider(currency: string, countryCode: string): PayoutProviderResolution {
  const corridor = resolveTransferCorridor(currency, countryCode);
  let provider = null;
  switch (corridor.currency) {
    case 'NGN':
      provider = resolveNgnProvider();
      break;
    case 'UGX':
      provider = resolveUgxProvider();
      break;
    case 'KES':
      provider = resolveKesProvider();
      break;
    case 'GHS':
      provider = resolveGhsProvider();
      break;
    case 'ZAR':
      provider = resolveZarProvider();
      break;
    default:
      provider = null;
  }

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

export const resolvePayoutCorridor = resolveTransferCorridor;
export const resolvePayoutProvider = resolveInstitutionProvider;
