import { Reflector } from '@nestjs/core';
import { RATE_LIMIT_POLICY_KEY } from '../common/rate-limit/rate-limit.types';
import { ReservationsController } from './reservations.controller';

describe('ReservationsController rate-limit policy wiring', () => {
  const reflector = new Reflector();

  it.each(['create', 'accept', 'reject', 'cancel', 'complete'] as const)(
    'marks %s as reservationWrite',
    (method) => {
      const handler = ReservationsController.prototype[method];
      expect(reflector.get(RATE_LIMIT_POLICY_KEY, handler)).toBe('reservationWrite');
    },
  );

  it('does not rate-limit read-only reservation list/detail with reservationWrite', () => {
    expect(reflector.get(RATE_LIMIT_POLICY_KEY, ReservationsController.prototype.mine)).toBeUndefined();
    expect(reflector.get(RATE_LIMIT_POLICY_KEY, ReservationsController.prototype.detail)).toBeUndefined();
  });
});
