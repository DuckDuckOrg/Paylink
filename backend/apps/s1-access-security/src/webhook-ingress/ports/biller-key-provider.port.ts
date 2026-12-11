/**
 * S5 owns biller configuration, including the webhook signing secret. S1 reads
 * it over an internal call; it never stores a second writable copy.
 */
export abstract class BillerKeyProvider {
  abstract webhookSecret(billerCode: string): Promise<string>;
}
