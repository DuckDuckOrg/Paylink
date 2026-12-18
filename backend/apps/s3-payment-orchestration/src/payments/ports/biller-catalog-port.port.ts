export interface CatalogFieldRule {
  fieldName: string;
  dataType: 'STRING' | 'NUMBER' | 'PHONE';
  required: boolean;
  validationRegex: string | null;
  displayOrder: number;
}

export interface CatalogServiceDescriptor {
  billerId: string;
  billerCode: string;
  billerEnabled: boolean;
  settlementCycle: 'REAL_TIME' | 'BATCH';
  serviceId: string;
  serviceEnabled: boolean;
  inputFields: CatalogFieldRule[];
}

export abstract class BillerCatalogPort {
  abstract getService(
    billerId: string,
    serviceId: string,
  ): Promise<CatalogServiceDescriptor | null>;
}
