'use strict';

const ext = typeof browser !== 'undefined' ? browser : chrome;
const api = self.OneNavApi;

const STORE_DEFAULTS = {
  site: '',
  token: '',
  defaults: { fid: 0, property: 0, weight: 0 },
  defaultCatName: '',
  catsCache: { at: 0, site: '', list: [] }
};

const el = function (id) { return document.getElementById(id); };

let settings = STORE_DEFAULTS;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  el('pasteBtn').addEventListener('click', applyPaste);
  el('testBtn').addEventListener('click', onTest);
  el('saveBtn').addEventListener('click', onSave);
  el('saveBtn2').addEventListener('click', onSave);
  el('refreshCatBtn').addEventListener('click', function () { loadCategories(true); });
  el('openSiteBtn').addEventListener('click', openSite);
  el('site').addEventListener('blur', function () {
    const fixed = api.normalizeSite(el('site').value);
    if (fixed) el('site').value = fixed;
  });

  try {
    settings = await ext.storage.local.get(STORE_DEFAULTS);
  } catch (e) {
    show('读取本机配置失败：' + e.message, 'err');
    return;
  }

  el('site').value = settings.site || '';
  el('token').value = settings.token || '';
  el('defaultWeight').value = Number(settings.defaults && settings.defaults.weight) || 0;
  el('defaultPublic').checked = Number(settings.defaults && settings.defaults.property) !== 1;

  if (settings.site && settings.token) {
    await loadCategories(false);
  }
}

function show(text, kind) {
  const banner = el('status');
  if (!text) {
    banner.hidden = true;
    banner.textContent = '';
    return;
  }
  banner.hidden = false;
  banner.className = 'banner ' + (kind || '');
  banner.textContent = text;
}

function readForm() {
  const site = api.normalizeSite(el('site').value);
  const token = api.cleanToken(el('token').value);
  return { site: site, token: token };
}

function openSite() {
  const site = api.normalizeSite(el('site').value) || settings.site;
  if (!site) {
    show('还没有填写服务器地址。', 'warn');
    return;
  }
  ext.tabs.create({ url: site });
}

function applyPaste() {
  const raw = el('paste').value;
  if (!raw.trim()) {
    show('请先把配置文本粘贴到输入框里。', 'warn');
    return;
  }
  const found = api.parseConfigText(raw);
  if (!found.site && !found.token) {
    show('没能识别出服务器地址或 Token，请把地址和 Token 分别填到上面的两个输入框。', 'err');
    return;
  }
  if (found.site) el('site').value = found.site;
  if (found.token) el('token').value = found.token;

  const parts = [];
  if (found.site) parts.push('服务器地址');
  if (found.token) parts.push('Token');

  if (found.site && found.token) {
    show('已识别并填入：' + parts.join('、') + '。点一下「测试连接」确认无误即可。', 'ok');
  } else if (found.site) {
    show('已识别服务器地址，但这段文本里没有 32 位 Token，请手动粘贴 Token。', 'warn');
  } else {
    show('已识别 Token，但没找到服务器地址，请手动填写，例如 https://你的域名。', 'warn');
  }
}

/** Firefox 的 MV3 主机权限可能需要用户手动授予；Chrome 里若已在 host_permissions 中会直接返回 true */
async function ensureOriginPermission(site) {
  if (!ext.permissions || !ext.permissions.request) return true;
  try {
    const origin = new URL(site).origin + '/*';
    const granted = await ext.permissions.request({ origins: [origin] });
    return !!granted;
  } catch (e) {
    return true;
  }
}

async function onTest() {
  const form = readForm();
  if (!form.site) {
    show('请先填写服务器地址，例如 https://nav.example.com', 'err');
    return;
  }
  if (!form.token) {
    show('请先填写 API Token。', 'err');
    return;
  }

  await ensureOriginPermission(form.site);

  const btn = el('testBtn');
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = '测试中…';
  show('正在连接 ' + form.site + ' …', 'warn');

  try {
    const info = await api.appInfo(form);
    el('site').value = form.site;
    el('token').value = form.token;
    const parts = ['连接成功'];
    if (info.onenav_version) parts.push('OneNav ' + String(info.onenav_version).trim());
    if (info.username) parts.push('用户 ' + info.username);
    if (info.cat_num !== undefined) parts.push('分类 ' + info.cat_num + ' 个');
    if (info.link_num !== undefined) parts.push('链接 ' + info.link_num + ' 条');
    show(parts.join(' · ') + '。记得点「保存设置」。', 'ok');
    await loadCategories(true, { site: form.site, token: form.token });
  } catch (e) {
    show('连接失败：' + e.message, 'err');
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

let currentCategories = [];

async function loadCategories(force, override) {
  const cfg = override || readForm();
  if (!cfg.site || !cfg.token) {
    el('catHint').hidden = false;
    el('catHint').textContent = '先填写并保存服务器地址与 Token，再刷新分类。';
    return;
  }

  const cache = settings.catsCache || { at: 0, site: '', list: [] };
  const useCache = !force && cache.site === cfg.site && cache.list && cache.list.length;

  const btn = el('refreshCatBtn');
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = '加载中…';

  try {
    currentCategories = useCache ? cache.list : await api.getCategories(cfg);
    renderCategorySelect();
    el('catHint').hidden = true;
    if (!useCache) {
      settings.catsCache = { at: Date.now(), site: cfg.site, list: currentCategories };
      try { await ext.storage.local.set({ catsCache: settings.catsCache }); } catch (e) {}
    }
  } catch (e) {
    if (cache.list && cache.list.length) {
      currentCategories = cache.list;
      renderCategorySelect();
      show('分类刷新失败，已使用上次缓存：' + e.message, 'warn');
    } else {
      el('catHint').hidden = false;
      el('catHint').textContent = '分类加载失败：' + e.message;
    }
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
  }
}

function renderCategorySelect() {
  const select = el('defaultCat');
  const keep = String((settings.defaults && settings.defaults.fid) || select.value || '');
  select.innerHTML = '';

  if (!currentCategories.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '没有拿到分类';
    select.appendChild(opt);
    return;
  }

  const childrenOf = function (pid) {
    return currentCategories.filter(function (c) { return Number(c.fid) === pid; });
  };

  const append = function (cat, prefix) {
    const opt = document.createElement('option');
    opt.value = String(cat.id);
    opt.dataset.name = cat.name;
    opt.textContent = prefix + cat.name + (Number(cat.property) === 1 ? '（私有）' : '');
    select.appendChild(opt);
    childrenOf(Number(cat.id)).forEach(function (child) { append(child, prefix + '　└ '); });
  };

  const roots = currentCategories.filter(function (c) { return Number(c.fid) === 0; });
  (roots.length ? roots : currentCategories).forEach(function (cat) { append(cat, ''); });

  if (keep && select.querySelector('option[value="' + keep + '"]')) select.value = keep;
}

async function onSave() {
  const form = readForm();
  if (!form.site) {
    show('服务器地址不能为空，例如 https://nav.example.com', 'err');
    el('site').focus();
    return;
  }
  if (!form.token) {
    show('API Token 不能为空。', 'err');
    el('token').focus();
    return;
  }

  const select = el('defaultCat');
  const picked = select.selectedOptions && select.selectedOptions[0];
  const fid = Number(select.value) || 0;
  const catName = picked && picked.dataset ? (picked.dataset.name || '') : '';
  const weight = Math.max(0, Math.min(9999, parseInt(el('defaultWeight').value, 10) || 0));

  const next = {
    site: form.site,
    token: form.token,
    defaults: {
      fid: fid,
      property: el('defaultPublic').checked ? 0 : 1,
      weight: weight
    },
    defaultCatName: catName,
    catsCache: { at: 0, site: '', list: [] }
  };

  try {
    await ext.storage.local.set(next);
    settings = Object.assign({}, settings, next);
    el('site').value = form.site;
    if (!fid) {
      show('已保存。但还没选默认分类，右键快速收藏会先提示你去选分类。', 'warn');
    } else {
      show('已保存：' + form.site + ' · 默认分类「' + catName + '」' + (next.defaults.property ? ' · 私有' : ' · 公开'), 'ok');
    }
  } catch (e) {
    show('保存失败：' + e.message, 'err');
  }
}
