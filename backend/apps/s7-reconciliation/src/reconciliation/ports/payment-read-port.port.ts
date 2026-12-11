export class PaymentReadPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
