import crypto from 'node:crypto';

/** 對外連結（LINE 圖片、手機聲音庫頁）的簽章，避免網址被猜到 */
export function signer(secret) {
  const key = secret || 'dev-secret';
  const mac = (s) => crypto.createHmac('sha256', key).update(s).digest('base64url').slice(0, 22);
  return {
    sign(payload, ttlMs = 24 * 3600e3) {
      const exp = Math.floor((Date.now() + ttlMs) / 1000);
      return { exp, sig: mac(`${payload}|${exp}`) };
    },
    verify(payload, exp, sig) {
      if (!exp || Number(exp) * 1000 < Date.now()) return false;
      const expected = mac(`${payload}|${exp}`);
      return sig?.length === expected.length && crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(expected));
    },
  };
}
