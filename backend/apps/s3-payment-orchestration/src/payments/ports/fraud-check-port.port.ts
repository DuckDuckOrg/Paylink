export class FraudCheckPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
