import type { PaymentView } from './payment-view';

/** One keyset page: `nextCursor` is null on the last page. */
export interface PaymentPage {
  items: PaymentView[];
  nextCursor: string | null;
}
