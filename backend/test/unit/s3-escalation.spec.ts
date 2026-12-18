import { BusinessCalendar } from '../../apps/s3-payment-orchestration/src/payments/business-calendar.service';
import { EscalationService } from '../../apps/s3-payment-orchestration/src/payments/escalation-service.service';
import { EscalationNotifier } from '../../apps/s3-payment-orchestration/src/payments/ports/escalation-notifier.port';
import { escalationDeadline } from '../../apps/s3-payment-orchestration/src/unknown-resolution/domain/resolution-outcome';
import { buildS3 } from '../doubles/s3-fakes';
import { MemoryAuditPort, MemoryUnitOfWork } from '../doubles/s3-fakes';

const NOW = new Date('2026-12-17T12:00:00Z');

class FailingNotifier extends EscalationNotifier {
  async notifySupport(): Promise<void> {
    throw new Error('S6 unavailable');
  }
}

describe('S3-UNKNOWN-01 - escalation', () => {
  it('S3-UNKNOWN-01 - escalate writes the audit row and the outbox event together', async () => {
    const built = buildS3();

    const ticket = await built.escalation.escalate('PL-2026-000123', NOW, 'support needed', NOW);

    expect(built.audit.entries).toEqual([
      expect.objectContaining({
        action: 'PAYMENT_ESCALATED',
        paymentRef: 'PL-2026-000123',
        reason: 'support needed',
      }),
    ]);
    expect(built.outbox.events).toEqual([
      expect.objectContaining({
        eventType: 'payment.escalated',
        aggregateType: 'Payment',
        aggregateId: 'PL-2026-000123',
        payload: expect.objectContaining({
          ticketId: ticket.ticketId,
          paymentRef: 'PL-2026-000123',
          deadline: NOW.toISOString(),
        }),
      }),
    ]);
  });

  it('S3-UNKNOWN-01 - a live payment escalates at T+1', () => {
    const calendar = new BusinessCalendar();

    const deadline = escalationDeadline('TIMEOUT_REQUERY', NOW, calendar);

    expect(deadline.getTime() - NOW.getTime()).toBe(24 * 60 * 60 * 1000);
  });

  it('S3-UNKNOWN-01 - a batch payment escalates at T+2 business days', () => {
    const calendar = new BusinessCalendar();
    // Thursday 17 Dec 2026: Friday/Saturday are the weekend, so T+2 is Monday.
    const thursday = new Date('2026-12-17T09:00:00Z');

    const deadline = escalationDeadline('BATCH_RESULT', thursday, calendar);

    expect(calendar.businessDate(deadline)).toBe('2026-12-21');
    expect(calendar.isBusinessDay(deadline)).toBe(true);
  });

  it('S3-UNKNOWN-01 - a notifier failure rolls the escalation back', async () => {
    const audit = new MemoryAuditPort();
    const unitOfWork = new MemoryUnitOfWork();
    const service = new EscalationService(audit, new FailingNotifier(), unitOfWork);

    await expect(service.escalate('PL-2026-000123', NOW, 'support needed', NOW)).rejects.toThrow(
      'S6 unavailable',
    );

    expect(audit.entries).toEqual([]);
    expect(unitOfWork.rollbacks).toBe(1);
  });
});
