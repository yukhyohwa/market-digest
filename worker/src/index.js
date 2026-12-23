// Market Digest Worker：共享密码门 + 静态资产托管。
// 密码存 Workers secret APP_PASSWORD；通过校验后用 env.ASSETS 提供静态页面与数据。

const COOKIE_NAME = 'md_auth';
const LOGIN_HTML = `<!DOCTYPE html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Market Digest · 输入密码</title>
<style>
 body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;
 background:#131314;color:#e3e3e3;font-family:Roboto,system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
 .card{background:#1e1f20;border-radius:24px;padding:32px 28px;width:88%;max-width:340px;text-align:center}
 h1{font-size:20px;font-weight:500;margin:0 0 8px}p{color:#9aa0a6;font-size:13px;margin:0 0 20px}
 input{width:100%;padding:12px 14px;font-size:16px;border-radius:12px;border:1px solid #3c4043;
 background:#131314;color:#e3e3e3;outline:none;box-sizing:border-box}
 input:focus{border-color:#a8c7fa}
 button{width:100%;margin-top:14px;padding:12px 0;font-size:15px;font-weight:500;border:none;
 border-radius:22px;background:#a8c7fa;color:#062e6f;cursor:pointer}
 .err{color:#f28b82;font-size:13px;margin-top:12px;min-height:18px}
</style></head><body><div class="card"><h1>Market Digest</h1>
<p>请输入访问密码</p>
<form method="post"><input type="password" name="password" placeholder="访问密码" autofocus required>
<button type="submit">进入</button></form>
<div class="err">__ERROR__</div></div></body></html>`;

async function sha256(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('');
}

function loginRedirect(pathname, expected) {
  return new Response(null, {
    status: 302,
    headers: {
      Location: pathname,
      'Set-Cookie': `${COOKIE_NAME}=${expected}; Path=/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax`
    }
  });
}

export default {
  async fetch(request, env, ctx) {
    const password = env.APP_PASSWORD;
    if (!password) { return env.ASSETS.fetch(request); }

    const expected = await sha256(password);
    const cookie = request.headers.get('Cookie') || '';
    if (cookie.includes(`${COOKIE_NAME}=${expected}`)) {
      return env.ASSETS.fetch(request); // 已认证
    }

    const url = new URL(request.url);

    // ?key=密码 直接登录（方便手机首次打开）
    if (url.searchParams.get('key') === password) {
      url.searchParams.delete('key');
      return loginRedirect(url.pathname, expected);
    }

    if (request.method === 'POST') {
      const form = await request.formData().catch(() => null);
      if (form && form.get('password') === password) {
        return loginRedirect(url.pathname, expected);
      }
      return new Response(LOGIN_HTML.replace('__ERROR__', '密码不正确，请重试'), {
        status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }

    return new Response(LOGIN_HTML.replace('__ERROR__', ''), {
      status: 401, headers: { 'Content-Type': 'text/html; charset=utf-8' }
    });
  }
};
