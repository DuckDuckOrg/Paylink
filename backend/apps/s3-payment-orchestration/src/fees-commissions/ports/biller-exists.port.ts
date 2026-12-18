/** Read-only ownership check: fee rules reference S5 billers, never copy them. */
export abstract class BillerExistsPort {
  abstract exists(billerId: string): Promise<boolean>;
}
