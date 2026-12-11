export class AuthAuditPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
