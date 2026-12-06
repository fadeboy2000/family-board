/** 看板即時更新：Server-Sent Events */
export class EventHub {
  constructor() {
    this.clients = new Set();
    this.heartbeat = setInterval(() => this.#write(': ping\n\n'), 25_000);
    this.heartbeat.unref?.();
  }

  attach(req, res) {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    });
    res.write('retry: 5000\n\n');
    this.clients.add(res);
    const who = describeClient(req);
    console.log(`[events] ${who} 連上（目前 ${this.clients.size} 個）`);
    req.on('close', () => {
      this.clients.delete(res);
      console.log(`[events] ${who} 離線（目前 ${this.clients.size} 個）`);
    });
  }

  broadcast(type, data = {}) {
    if (type === 'surprise') console.log(`[events] 送出驚喜 #${data.id} 給 ${this.clients.size} 個連線`);
    this.#write(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  #write(chunk) {
    for (const res of this.clients) {
      try {
        res.write(chunk);
      } catch {
        this.clients.delete(res);
      }
    }
  }

  close() {
    clearInterval(this.heartbeat);
    for (const res of this.clients) res.end();
    this.clients.clear();
  }
}

/** 方便從日誌看出是誰連上：電視 App 背景監聽、看板網頁、手機或電腦瀏覽器 */
function describeClient(req) {
  const ua = req.headers['user-agent'] || '';
  const ip = (req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').toString().replace('::ffff:', '');
  let kind = '瀏覽器';
  if (/Dalvik/i.test(ua)) kind = '電視 App 背景監聽';
  else if (/; wv\)/.test(ua)) kind = '電視看板網頁';
  return `${kind} ${ip}`;
}
