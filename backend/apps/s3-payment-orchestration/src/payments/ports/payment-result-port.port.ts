export class PaymentResultPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
