/**
 * OneNav API 封装（经典脚本，可直接被 popup / options / background 复用）
 * 接口约定：{站点}/index.php?c=api&method=xxx，Token 通过 POST 的 token 字段传递
 */
(function (global) {
  'use strict';

  var TIMEOUT = 15000;

  /** 规范化站点地址：允许粘贴带 index.php、?c=api、结尾斜杠、缺协议、被括号/竖线包裹等写法 */
  function normalizeSite(raw) {
    var s = String(raw == null ? '' : raw).trim();
    if (!s) return '';

    // 只去掉成对包裹的符号（引号、中英文括号、方括号），避免破坏 http://[::1] 这类地址
    var pairs = { '(': ')', '（': '）', '[': ']', '［': '］', '<': '>', '"': '"', "'": "'", '`': '`' };
    var trimmed = true;
    while (trimmed) {
      trimmed = false;
      s = s.trim();
      var close = pairs[s.charAt(0)];
      if (close && s.length > 1 && s.charAt(s.length - 1) === close) {
        s = s.slice(1, -1);
        trimmed = true;
      }
    }
    // OneNav 一键复制的格式是「地址|Token」，这里只保留地址
    s = s.replace(/[|｜].*$/, '').trim();
    if (!s) return '';

    if (!/^https?:\/\//i.test(s)) {
      // 只输入了域名 / IP:端口 时自动补 https，其他内容视为无效
      var hostPattern = /^(localhost|\d{1,3}(\.\d{1,3}){3}|[a-z0-9-]+(\.[a-z0-9-]+)+)(:\d+)?(\/.*)?$/i;
      if (!hostPattern.test(s)) return '';
      s = 'https://' + s.replace(/^\/+/, '');
    }
    var u;
    try {
      u = new URL(s);
    } catch (e) {
      return '';
    }
    if (!u.hostname) return '';
    var path = u.pathname.replace(/\/index\.php.*$/i, '');
    path = path.replace(/\/+$/, '');
    if (path === '/') path = '';
    return u.origin + path;
  }

  function endpoint(site, method) {
    return normalizeSite(site) + '/index.php?c=api&method=' + encodeURIComponent(method);
  }

  /** 尽量从返回文本里解析 JSON（部分主机/插件会在 JSON 前后插入内容） */
  function parseJsonLoose(text) {
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (e) {}
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(raw.slice(start, end + 1));
      } catch (e) {}
    }
    return null;
  }

  function snippet(text) {
    var s = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (s.length > 120) s = s.slice(0, 120) + '…';
    return s || '（空响应）';
  }

  /** 把后端错误码翻译成可读提示 */
  function toError(data) {
    if (!data || typeof data !== 'object') return new Error('服务器返回了无法识别的内容');
    if (data.code === 0 || data.code === 200) return null;
    var code = data.code;
    var raw = String(data.err_msg || data.msg || '');
    var msg;
    if (code === -1002) msg = 'Token 不正确或已失效，请到后台重新获取 Token';
    else if (code === -1007) msg = '分类不存在，请点「刷新」重新加载分类';
    else if (code === -1008) msg = '标题不能为空';
    else if (code === -1009) msg = '链接不能为空';
    else if (code === -1010) msg = '链接格式不合法，需要以 http:// 或 https:// 开头';
    else if (code === -1011) msg = '这个链接已经收藏过了';
    else if (code === -2000 && /SecretKey/i.test(raw)) msg = '后台还没有生成 SecretKey，请先在后台生成后再复制 Token';
    else if (raw) msg = raw;
    else msg = '请求失败（错误码 ' + code + '）';
    var err = new Error(msg);
    err.code = code;
    err.raw = raw;
    return err;
  }

  /** 免费主机（testcookie 模块）的 aes.js 校验页 */
  function isChallenge(text) {
    return typeof text === 'string' && text.indexOf('toNumbers(') >= 0 && text.indexOf('__test') >= 0;
  }

  function getExt() {
    if (typeof browser !== 'undefined' && browser && browser.tabs) return browser;
    if (typeof chrome !== 'undefined' && chrome && chrome.tabs) return chrome;
    return null;
  }

  function sleep(ms) {
    return new Promise(function (r) { setTimeout(r, ms); });
  }

  function waitTabComplete(tabId, timeout) {
    var ext = getExt();
    return new Promise(function (resolve) {
      var done = false;
      var finish = function () {
        if (done) return;
        done = true;
        try { ext.tabs.onUpdated.removeListener(onUpdate); } catch (e) {}
        resolve();
      };
      var onUpdate = function (id, info) {
        if (id === tabId && info && info.status === 'complete') finish();
      };
      try { ext.tabs.onUpdated.addListener(onUpdate); } catch (e) { return finish(); }
      setTimeout(finish, timeout);
    });
  }

  /**
   * 打开一个后台标签页让浏览器自己跑 /aes.js 挑战、写入 __test Cookie，
   * 随后关闭标签页，调用方再重试一次请求。
   */
  async function solveChallenge(site) {
    var ext = getExt();
    if (!ext) return false;
    var tabId = null;
    try {
      var tab = await ext.tabs.create({ url: site + '/', active: false });
      tabId = tab && tab.id;
      if (tabId === undefined || tabId === null) return false;
      await waitTabComplete(tabId, 12000);
      await sleep(1200);
      await waitTabComplete(tabId, 4000);
      return true;
    } catch (e) {
      return false;
    } finally {
      if (tabId !== undefined && tabId !== null) {
        try { await ext.tabs.remove(tabId); } catch (e) {}
      }
    }
  }

  async function request(cfg, method, params, retried) {
    var site = normalizeSite(cfg && cfg.site);
    var token = String((cfg && cfg.token) || '').trim();
    if (!site) throw new Error('服务器地址无效，请填写完整地址，例如 https://nav.example.com');
    if (!token) throw new Error('缺少 API Token，请先在设置里填写');

    var body = new URLSearchParams();
    Object.keys(params || {}).forEach(function (k) {
      var v = params[k];
      if (v !== undefined && v !== null) body.append(k, String(v));
    });
    body.append('token', token);

    var ctrl = typeof AbortController === 'function' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, TIMEOUT) : 0;
    var res;
    try {
      res = await fetch(endpoint(site, method), {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
        body: body.toString(),
        // 必须带上站点 Cookie：免费主机的浏览器校验（__test）靠它放行
        credentials: 'include',
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
    } catch (e) {
      if (e && e.name === 'AbortError') throw new Error('请求超时，服务器没有响应');
      throw new Error('无法连接服务器（网络错误、证书问题，或免费主机的验证页拦截）');
    } finally {
      if (timer) clearTimeout(timer);
    }

    var text = await res.text();
    if (!res.ok) throw new Error('服务器返回 HTTP ' + res.status + '：' + snippet(text));

    var data = parseJsonLoose(text);
    if (!data) {
      if (isChallenge(text)) {
        if (!retried) {
          var solved = await solveChallenge(site);
          if (solved) return request(cfg, method, params, true);
        }
        var challengeErr = new Error('站点被免费主机的浏览器校验（aes.js / __test）拦住了：请先用浏览器正常打开一次该站点，等页面加载完再重试；如果浏览器禁用了 Cookie 或处在无痕模式，也会导致失败。');
        challengeErr.challenge = true;
        throw challengeErr;
      }
      throw new Error('返回的不是 JSON：' + snippet(text) + '（站点可能被主机插入了广告/验证页，先在浏览器里打开站点完成验证再试）');
    }
    return data;
  }

  /** 添加链接：fid 为分类 ID（必须存在），property 1=私有 0=公开 */
  async function addLink(cfg, item) {
    var data = await request(cfg, 'add_link', {
      fid: item.fid,
      title: item.title,
      url: item.url,
      description: item.description || '',
      weight: item.weight || 0,
      property: item.property ? 1 : 0,
      url_standby: item.url_standby || ''
    });
    var err = toError(data);
    if (err) throw err;
    return data;
  }

  /** 获取全部分类（含私有分类） */
  async function getCategories(cfg) {
    var data = await request(cfg, 'category_list', { page: 1, limit: 5000 });
    var err = toError(data);
    if (err) throw err;
    return Array.isArray(data.data) ? data.data : [];
  }

  /** 站点信息（也用于连接测试） */
  async function appInfo(cfg) {
    var data = await request(cfg, 'app_info', {});
    var err = toError(data);
    if (err) throw err;
    return data.data || {};
  }

  function cleanToken(raw) {
    var t = String(raw == null ? '' : raw).trim();
    t = t.replace(/^bearer\s+/i, '').replace(/["'`]/g, '').trim();
    // 支持直接粘贴含标题的片段，如 token=xxxx / Token：xxxx / 令牌：xxxx
    var hit = t.match(/\b[a-f0-9]{32}\b/i);
    if (hit) return hit[0].toLowerCase();
    return t.replace(/\s+/g, '');
  }

  function walkStrings(obj, cb, depth) {
    if (!obj || typeof obj !== 'object' || depth > 4) return;
    Object.keys(obj).forEach(function (k) {
      var v = obj[k];
      if (typeof v === 'string') cb(k, v);
      else if (v && typeof v === 'object') walkStrings(v, cb, depth + 1);
    });
  }

  var SITE_KEY = /^(url|site|siteurl|baseurl|home|host|domain|address|api|apiurl|apisite|link|server|root|endpoint|addr)$/;
  var TOKEN_KEY = /^(token|apitoken|accesstoken|secret|secretkey|key|auth|apikey)$/;

  /**
   * 宽容解析从 OneNav 后台复制来的配置：
   * 支持 JSON、key=value、整段说明文字；JSON 里认不出的字段名还会用正则兜底
   */
  function parseConfigText(text) {
    var result = { site: '', token: '' };
    var raw = String(text == null ? '' : text).trim();
    if (!raw) return result;

    var json = parseJsonLoose(raw);
    if (typeof json === 'string') {
      // 形如 "https://xxx" 的裸字符串
      result.site = normalizeSite(json);
    } else if (json && typeof json === 'object') {
      var hit = { site: '', token: '' };
      walkStrings(json, function (k, v) {
        // 统一字段名写法：site_url / siteUrl / SITE-URL 都归一成 siteurl
        var key = String(k).toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!hit.site && SITE_KEY.test(key)) hit.site = v;
        if (!hit.token && TOKEN_KEY.test(key)) hit.token = v;
      }, 0);
      result.site = normalizeSite(hit.site);
      result.token = cleanToken(hit.token);
    }

    // 兜底扫描：补上 JSON 里没匹配到字段名的部分（找不到就保持原样）
    if (!result.site || !result.token) {
      var scanText = raw;
      if (!/https?:\/\//i.test(scanText) && /%3a%2f%2f/i.test(scanText)) {
        try { scanText = decodeURIComponent(raw); } catch (e) {}
      }
      if (!result.site) {
        var mUrl = scanText.match(/https?:\/\/[^\s"'`<>&，,。；;、）)】\]\\|｜［］]+/i);
        if (mUrl) result.site = normalizeSite(mUrl[0]);
      }
      if (!result.token) {
        var mToken = scanText.match(/\b[a-f0-9]{32}\b/i);
        if (mToken) result.token = mToken[0].toLowerCase();
      }
    }

    return result;
  }

  global.OneNavApi = {
    normalizeSite: normalizeSite,
    cleanToken: cleanToken,
    parseConfigText: parseConfigText,
    parseJsonLoose: parseJsonLoose,
    addLink: addLink,
    getCategories: getCategories,
    appInfo: appInfo,
    endpoint: endpoint
  };
})(typeof self !== 'undefined' ? self : window);
