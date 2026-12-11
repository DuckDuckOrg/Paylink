export class CachePort {
  notImplemented(operation: string): never {
    throw new Error(`${operation} is not implemented`);
  }
}
