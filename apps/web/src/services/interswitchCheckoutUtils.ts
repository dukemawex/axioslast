export function inferCheckoutCancelled(checkoutResponse: unknown): boolean {
  if (!checkoutResponse || typeof checkoutResponse !== 'object') return false;
  const raw = checkoutResponse as Record<string, unknown>;

  const maybeCode =
    raw.responseCode ??
    raw.response_code ??
    raw.respCode ??
    raw.respcode ??
    raw.status ??
    raw.message;

  const text = String(maybeCode || '').toLowerCase();
  return text.includes('cancel') || text.includes('close');
}

export function isVerifiedFundingSuccess(result: { success: boolean; status: string }): boolean {
  return result.success === true && result.status === 'success';
}
