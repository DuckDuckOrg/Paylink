/**
 * Resolves the S2 wallet of a customer. The wallet is S2's aggregate; S3
 * stores only the id it needs on its payment row.
 */
export abstract class WalletLookupPort {
  abstract walletFor(customerId: string): Promise<string>;
}
