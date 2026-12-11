export class CardGatewayPort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
