import { Injectable } from '@nestjs/common';

export type NetCoRowStatus = 'SUBMITTED' | 'SUCCESS' | 'FAILURE';

export interface NetCoBatchRow {
  paymentRef: string;
  status: NetCoRowStatus;
  resultCode?: string | null;
}

const HEADER = 'payment_ref,status,result_code';
const STATUSES: readonly NetCoRowStatus[] = ['SUBMITTED', 'SUCCESS', 'FAILURE'];

/** NetCo daily batch CSV: `payment_ref,status,result_code`. */
@Injectable()
export class NetCoCsvCodec {
  encode(rows: NetCoBatchRow[]): string {
    const lines = rows.map((row) => [row.paymentRef, row.status, row.resultCode ?? ''].join(','));
    return [HEADER, ...lines].join('\n') + '\n';
  }

  decode(content: string): NetCoBatchRow[] {
    const rows = content
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0);
    if (rows.length === 0) {
      return [];
    }
    if (rows[0] !== HEADER) {
      throw new TypeError(`NetCo CSV header must be ${HEADER}`);
    }
    return rows.slice(1).map((line, index) => {
      const cells = line.split(',').map((cell) => cell.trim());
      if (cells.length !== 3) {
        throw new TypeError(`NetCo CSV line ${index + 2} has ${cells.length} columns`);
      }
      const [paymentRef, status, resultCode] = cells;
      if (!paymentRef) {
        throw new TypeError(`NetCo CSV line ${index + 2} has no payment_ref`);
      }
      if (!STATUSES.includes(status as NetCoRowStatus)) {
        throw new TypeError(`NetCo CSV line ${index + 2} has unknown status ${status}`);
      }
      return {
        paymentRef,
        status: status as NetCoRowStatus,
        resultCode: resultCode || null,
      };
    });
  }
}
