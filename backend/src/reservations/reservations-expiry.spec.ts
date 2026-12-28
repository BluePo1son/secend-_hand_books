import { ReservationsService } from './reservations.service';

describe('ReservationsService expiry persistence', () => {
  it('persists EXPIRED for an overdue pending reservation even when the listing is already ON_SALE', async () => {
    const now = new Date('2026-12-28T00:00:00.000Z');
    const deadline = new Date('2026-12-27T23:00:00.000Z');
    const reservationId = '11111111-1111-4111-8111-111111111111';
    const listingId = '22222222-2222-4222-8222-222222222222';
    const lockTx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ acquired: true }])
        .mockResolvedValueOnce([{ id: reservationId, listingId }]),
    };
    const tx = {
      $queryRaw: jest
        .fn()
        .mockResolvedValueOnce([{ id: listingId }])
        .mockResolvedValueOnce([
          {
            id: reservationId,
            listingId,
            buyerId: '33333333-3333-4333-8333-333333333333',
            sellerId: '44444444-4444-4444-8444-444444444444',
            status: 'PENDING_CONFIRMATION',
            confirmationDeadline: deadline,
          },
        ])
        .mockResolvedValueOnce([{ status: 'ON_SALE' }]),
      reservation: { update: jest.fn().mockResolvedValue({}) },
      listing: { update: jest.fn().mockResolvedValue({}) },
    };
    let calls = 0;
    const prisma = {
      $transaction: jest.fn(async (fn: (client: unknown) => Promise<unknown>) => {
        calls += 1;
        return fn(calls === 1 ? lockTx : tx);
      }),
    };
    const audit = { record: jest.fn().mockResolvedValue(undefined) };
    const service = new ReservationsService(
      prisma as never,
      {} as never,
      {} as never,
      {} as never,
      audit as never,
      {} as never,
    );

    const result = await service.runExpiryOnce(now);

    expect(result).toEqual({ acquired: true, candidates: 1, expired: 1, failed: 0 });
    expect(tx.reservation.update).toHaveBeenCalledWith({
      where: { id: reservationId },
      data: { status: 'EXPIRED' },
    });
    expect(tx.listing.update).not.toHaveBeenCalled();
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'RESERVATION_EXPIRED',
        targetId: reservationId,
      }),
      tx,
    );
  });
});
