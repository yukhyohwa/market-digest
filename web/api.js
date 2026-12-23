/* 数据层：动态后端（FastAPI）与静态托管（Cloudflare Pages）双模式。
   动态模式优先请求 /api/*；不可用时自动回退到同目录 data/*.json（静态只读版）。 */
window.API = {
  mode: 'api', // 'api' | 'static'（dashboard 成功回退后确定为 static）
  async _json(res) {
    if (!res.ok) {
      let msg = 'HTTP ' + res.status;
      try { msg = (await res.json()).detail || msg; } catch (e) { /* keep default */ }
      throw new Error(msg);
    }
    return res.json();
  },
  async dashboard() {
    if (this.mode === 'static') {
      return this._json(await fetch('data/dashboard.json'));
    }
    try {
      return await this._json(await fetch('/api/dashboard'));
    } catch (e) {
      // 后端不可用：尝试静态文件；静态文件也不存在则抛原始错误
      try {
        const res = await fetch('data/dashboard.json');
        if (res.ok) {
          this.mode = 'static';
          document.body.classList.add('static-mode');
          return await res.json();
        }
      } catch (ignored) { /* fall through */ }
      throw e;
    }
  },
  async refresh(force) {
    if (this.mode === 'static') { return { status: 'static' }; }
    return this._json(await fetch('/api/refresh' + (force ? '?force=true' : ''), { method: 'POST' }));
  },
  async refreshStatus() {
    if (this.mode === 'static') { return { running: false, last_run: null, last_error: null }; }
    return this._json(await fetch('/api/refresh/status'));
  },
  async systemInfo() {
    if (this.mode === 'static') {
      return this._json(await fetch('data/info.json'));
    }
    return this._json(await fetch('/api/system/info'));
  },
  // 管理操作仅动态模式可用；静态版只读，请在电脑端管理
  async editList(section, action, item) {
    if (this.mode === 'static') { throw new Error('静态版为只读，请在电脑端管理'); }
    return this._json(await fetch('/api/list/' + section, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: action, item: item })
    }));
  }
};
