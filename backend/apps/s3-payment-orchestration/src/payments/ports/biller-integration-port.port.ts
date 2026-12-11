export class BillerIntegrationPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
