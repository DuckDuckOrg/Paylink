export interface BillerFieldDefinition {
  fieldName: string;
  regex: string | null;
  required: boolean;
}

/** The S5 catalog's read-only view of one biller service. */
export interface BillerServiceDescriptor {
  billerId: string;
  serviceId: string;
  billerCode: string;
  serviceCode: string;
  enabled: boolean;
  batchOnly: boolean;
  fields: BillerFieldDefinition[];
}

/**
 * S5 owns billers, services and input fields. S3 reads them through this
 * port; it never reads `s5_biller` tables.
 */
export abstract class BillerCatalogPort {
  abstract getService(billerId: string, serviceId: string): Promise<BillerServiceDescriptor | null>;

  /** Resolves the biller of a service at payment time, from the quote. */
  abstract getServiceById(serviceId: string): Promise<BillerServiceDescriptor | null>;
}
