import fs from 'node:fs';
import path from 'node:path';

/**
 * Synology Photos 非官方 Web API（參考 github.com/zeichensatz/SynologyPhotosAPI）。
 * 參數在不同 DSM 版本可能不同：驗證階段請用瀏覽器開發者工具對照，必要時只改這個檔案。
 */
export class SynologySource {
  constructor({ synoUrl, synoUser, synoPass, synoSpace, albumIds }, cacheDir, fetchImpl = fetch) {
    this.name = 'syno';
    this.base = synoUrl;
    this.user = synoUser;
    this.pass = synoPass;
    this.ns = synoSpace === 'team' ? 'SYNO.FotoTeam' : 'SYNO.Foto';
    this.albumIds = albumIds;
    this.cacheDir = path.join(cacheDir, 'photo-cache');
    this.fetch = fetchImpl;
    this.sid = null;
    fs.mkdirSync(this.cacheDir, { recursive: true });
  }

  async #call(params, { raw = false, retry = true } = {}) {
    if (!this.sid) await this.login();
    const qs = new URLSearchParams({ ...params, _sid: this.sid });
    const res = await this.fetch(`${this.base}/webapi/entry.cgi?${qs}`);
    if (raw) {
      if (res.headers.get('content-type')?.includes('json')) {
        const j = await res.json();
        if (retry && [106, 107, 119].includes(j?.error?.code)) {
          this.sid = null;
          return this.#call(params, { raw, retry: false });
        }
        throw new Error(`Synology ${params.api} error ${j?.error?.code}`);
      }
      return Buffer.from(await res.arrayBuffer());
    }
    const j = await res.json();
    if (!j.success) {
      if (retry && [106, 107, 119].includes(j?.error?.code)) {
        this.sid = null; // session 過期
        return this.#call(params, { raw, retry: false });
      }
      throw new Error(`Synology ${params.api} error ${j?.error?.code}`);
    }
    return j.data;
  }

  async login() {
    const qs = new URLSearchParams({
      api: 'SYNO.API.Auth',
      version: '6',
      method: 'login',
      account: this.user,
      passwd: this.pass,
      format: 'sid',
    });
    const res = await this.fetch(`${this.base}/webapi/entry.cgi?${qs}`);
    const j = await res.json();
    if (!j.success) throw new Error(`Synology 登入失敗 ${j?.error?.code}`);
    this.sid = j.data.sid;
  }

  async *list() {
    const albums = this.albumIds.length ? this.albumIds : [null];
    for (const albumId of albums) {
      for (let offset = 0; ; offset += 500) {
        const params = {
          api: `${this.ns}.Browse.Item`,
          version: '1',
          method: 'list',
          offset: String(offset),
          limit: '500',
          sort_by: 'takentime',
          sort_direction: 'desc',
          additional: JSON.stringify(['thumbnail', 'address', 'person']),
        };
        if (albumId) params.album_id = albumId;
        const data = await this.#call(params);
        const items = data?.list || [];
        for (const it of items) {
          if (it.type && it.type !== 'photo') continue;
          const a = it.additional || {};
          yield {
            ref: String(it.id),
            cacheKey: a.thumbnail?.cache_key || null,
            // Synology Photos 的 time 是秒；是否已含時區需在 NAS 上實測
            takenAt: it.time ? it.time * 1000 : null,
            place: a.address?.city || a.address?.county || null,
            people: (a.person || []).map((p) => p.name).filter(Boolean),
            album: albumId,
          };
        }
        if (items.length < 500) break;
      }
    }
  }

  async imageFile(ref, cacheKey) {
    const file = path.join(this.cacheDir, `${ref.replace(/\W/g, '_')}.jpg`);
    if (fs.existsSync(file)) return file;
    const buf = await this.#call(
      {
        api: `${this.ns}.Thumbnail`,
        version: '2',
        method: 'get',
        mode: 'download',
        id: ref,
        type: 'unit',
        size: 'xl',
        cache_key: cacheKey || `${ref}_0`,
      },
      { raw: true },
    );
    fs.writeFileSync(file, buf);
    return file;
  }
}
