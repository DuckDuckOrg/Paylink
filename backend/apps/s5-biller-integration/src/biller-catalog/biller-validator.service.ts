import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { CreateBillerCommand, InputFieldCommand } from './domain/biller-catalog-command';

/**
 * Semantic validation that class-validator cannot express: uniqueness inside
 * the request, regex syntax and display ordering.
 */
@Injectable()
export class BillerValidator {
  validate(command: CreateBillerCommand): void {
    const serviceCodes = new Set<string>();
    for (const service of command.services) {
      if (serviceCodes.has(service.code)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Duplicate service code ${service.code}.`,
        });
      }
      serviceCodes.add(service.code);
      this.validateFields(service.fields);
    }
  }

  validateFields(fields: InputFieldCommand[]): void {
    const names = new Set<string>();
    const orders = new Set<number>();
    for (const field of fields) {
      if (names.has(field.fieldName)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Duplicate field name ${field.fieldName}.`,
        });
      }
      names.add(field.fieldName);

      if (orders.has(field.displayOrder)) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `Duplicate displayOrder ${field.displayOrder}.`,
        });
      }
      orders.add(field.displayOrder);

      if (field.validationRegex) {
        try {
          new RegExp(field.validationRegex);
        } catch {
          throw new UnprocessableEntityException({
            code: 'INVALID_FIELD_VALUE',
            message: `Field ${field.fieldName} has an invalid validationRegex.`,
          });
        }
      }
    }
    const sorted = Array.from(orders).sort((a, b) => a - b);
    for (let i = 0; i < sorted.length; i++) {
      if (sorted[i] !== i + 1) {
        throw new UnprocessableEntityException({
          code: 'INVALID_FIELD_VALUE',
          message: `displayOrder must be sequential starting from 1; got ${sorted.join(', ')}.`,
        });
      }
    }
  }
}
