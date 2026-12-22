import { FakeWechatLoginAdapter } from './fake-wechat-login.adapter';

describe('FakeWechatLoginAdapter', () => {
  const adapter = new FakeWechatLoginAdapter();

  it('maps a development code to a deterministic fake openid', async () => {
    await expect(adapter.exchangeCode('  dev-student-a  ')).resolves.toEqual({
      openid: 'fake:dev-student-a',
    });
    await expect(adapter.exchangeCode('dev-student-b')).resolves.toEqual({
      openid: 'fake:dev-student-b',
    });
  });

  it('rejects a blank code', async () => {
    await expect(adapter.exchangeCode('   ')).rejects.toThrow(/code/i);
  });
});

