import { interswitchPayoutProvider } from './interswitch.provider';
import type { PayoutProvider } from './types';

export function resolveUgxProvider(): PayoutProvider | null {
  const provider = (process.env.PAYOUT_PROVIDER_UGX || 'unsupported').trim().toLowerCase();
  return provider === 'interswitch' ? interswitchPayoutProvider : null;
}
