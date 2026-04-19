type PaymentMethod = 'card' | 'mobile_money' | 'bank_transfer' | 'ussd' | 'eft';

type Provider = 'interswitch' | 'flutterwave';

export function getCollectionProvider(countryCode: string, paymentMethod?: string): Provider {
  const country = countryCode.trim().toUpperCase();
  const method = (paymentMethod || '').trim().toLowerCase();

  if (country === 'NG') {
    return 'interswitch';
  }

  if (country === 'KE') {
    return method === 'card' ? 'interswitch' : 'flutterwave';
  }

  if (country === 'UG') {
    return method === 'card' ? 'interswitch' : 'flutterwave';
  }

  if (country === 'GH' || country === 'ZA') {
    return 'flutterwave';
  }

  return 'flutterwave';
}

export function getPayoutProvider(): Provider {
  return 'flutterwave';
}

export function getSupportedMethods(countryCode: string): PaymentMethod[] {
  const country = countryCode.trim().toUpperCase();

  if (country === 'NG') {
    return ['card', 'bank_transfer', 'ussd', 'mobile_money'];
  }

  if (country === 'KE') {
    return ['card', 'mobile_money', 'bank_transfer'];
  }

  if (country === 'GH') {
    return ['mobile_money', 'card', 'bank_transfer'];
  }

  if (country === 'UG') {
    return ['card', 'mobile_money'];
  }

  if (country === 'ZA') {
    return ['card', 'bank_transfer', 'eft'];
  }

  return ['card'];
}
