import { TokenService } from './token.service';

describe('TokenService', () => {
  const service = new TokenService();

  it('issues a URL-safe random token with at least 256 bits of entropy', () => {
    const first = service.issue();
    const second = service.issue();

    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
  });

  it('hashes tokens as 64 lowercase hex characters without storing the plaintext', () => {
    const token = service.issue();
    const hash = service.hash(token);

    expect(hash).toMatch(/^[0-9a-f]{64}$/);
    expect(hash).not.toContain(token);
    expect(service.hash(token)).toBe(hash);
    expect(service.hash(`${token}x`)).not.toBe(hash);
  });
});

