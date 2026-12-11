/**
 * @jest-environment node
 */
import {
  derToP1363,
  importVerifierKey,
  isAllowedAdUnit,
  parseAdUnitIds,
  splitSsvQuery,
  verifySsvQuery,
  type VerifierKeyLoader
} from '../../supabase/functions/_shared/admob/ssv';

const subtle = globalThis.crypto.subtle;

const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const toWebSafeBase64 = (bytes: Uint8Array) => toBase64(bytes).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// r||s → DER, the way AdMob sends it.
const p1363ToDer = (raw: Uint8Array) => {
  const integer = (part: Uint8Array) => {
    let bytes = Array.from(part);
    while (bytes.length > 1 && bytes[0] === 0) bytes = bytes.slice(1);
    if (bytes[0] & 0x80) bytes = [0, ...bytes];
    return [0x02, bytes.length, ...bytes];
  };
  const body = [...integer(raw.subarray(0, 32)), ...integer(raw.subarray(32))];
  return new Uint8Array([0x30, body.length, ...body]);
};

const setup = async () => {
  const pair = await subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
  const spki = new Uint8Array(await subtle.exportKey('spki', pair.publicKey));
  const publicKey = await importVerifierKey(toBase64(spki), subtle);
  const sign = async (message: string, keyId = '3335741209') => {
    const raw = new Uint8Array(
      await subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, pair.privateKey, new TextEncoder().encode(message))
    );
    return `?${message}&signature=${toWebSafeBase64(p1363ToDer(raw))}&key_id=${keyId}`;
  };
  const loader = jest.fn<ReturnType<VerifierKeyLoader>, Parameters<VerifierKeyLoader>>(async (keyId) =>
    keyId === '3335741209' ? publicKey : null
  );
  return { sign, loader };
};

const MESSAGE =
  'ad_network=5450213213286189855&ad_unit=2468840418&custom_data=0f8fad5b-d9cb-469f-a165-70867728950e&reward_amount=1&reward_item=%ED%8F%89%EA%B0%80&timestamp=1765400000000&transaction_id=123456789';

describe('AdMob SSV verification', () => {
  it('accepts a correctly signed callback', async () => {
    const { sign, loader } = await setup();
    await expect(verifySsvQuery(await sign(MESSAGE), loader, subtle)).resolves.toEqual({ ok: true });
  });

  it('rejects a tampered query, an unknown key and a malformed signature', async () => {
    const { sign, loader } = await setup();
    const signed = await sign(MESSAGE);

    await expect(verifySsvQuery(signed.replace('reward_amount=1', 'reward_amount=9'), loader, subtle)).resolves.toEqual({
      ok: false,
      reason: 'bad_signature'
    });
    await expect(verifySsvQuery(await sign(MESSAGE, '42'), loader, subtle)).resolves.toEqual({ ok: false, reason: 'unknown_key' });
    expect(loader).toHaveBeenCalledWith('42', true);
    await expect(verifySsvQuery(`?${MESSAGE}&signature=AAAA&key_id=1`, loader, subtle)).resolves.toEqual({
      ok: false,
      reason: 'malformed'
    });
    await expect(verifySsvQuery(`?${MESSAGE}`, loader, subtle)).resolves.toEqual({ ok: false, reason: 'malformed' });
  });

  it('signs over the raw query string before &signature=', () => {
    const parts = splitSsvQuery(`?${MESSAGE}&signature=MEUCIQ&key_id=7`);
    expect(parts?.message).toBe(MESSAGE);
    expect(parts?.keyId).toBe('7');
  });

  it('converts DER signatures with and without leading zero padding', () => {
    const raw = new Uint8Array(64);
    raw[0] = 0x80;
    raw[31] = 1;
    raw[32] = 0;
    raw[33] = 0x7f;
    raw[63] = 2;
    expect(derToP1363(p1363ToDer(raw))).toEqual(raw);
    expect(derToP1363(new Uint8Array([0x30, 0x02, 0x05, 0x00]))).toBeNull();
  });
});

describe('ad unit allow list', () => {
  it('accepts full IDs or the numeric part, matching what SSV sends', () => {
    const allowed = parseAdUnitIds('ca-app-pub-3780332868290454/2468840418, 1971368150');
    expect(isAllowedAdUnit('2468840418', allowed)).toBe(true);
    expect(isAllowedAdUnit('1971368150', allowed)).toBe(true);
    expect(isAllowedAdUnit('9999999999', allowed)).toBe(false);
    expect(isAllowedAdUnit(null, allowed)).toBe(false);
    expect(parseAdUnitIds('').size).toBe(0);
  });
});
