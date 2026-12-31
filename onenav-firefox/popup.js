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

const CACHE_TTL = 5 * 60 * 1000;

const el = function (id) { return document.getElementById(id); };

let settings = STORE_DEFAULTS;
let categories = [];
let saving = false;

document.addEventListener('DOMContentLoaded', init);

async function init() {
  el('optionsBtn').addEventListener('click', function () { ext.runtime.openOptionsPage(); });
  el('setupBtn').addEventListener('click', function () { ext.runtime.openOptionsPage(); });
  el('refreshCatBtn').addEventListener('click', function () { loadCategories(true); });
  el('addForm').addEventListener('submit', onSubmit);
  el('openSiteBtn').addEventListener('click', openSite);

  try {
    settings = await ext.storage.local.get(STORE_DEFAULTS);
  } catch (e) {
    setStatus('读取配置失败：' + e.message, 'err');
  }

  const configured = !!(settings.site && settings.token);
  el('setupView').hidden = configured;
  el('formView').hidden = !configured;
  el('siteLabel').textContent = settings.site || '未配置';

  renderShortcut();

  if (!configured) return;

  el('weight').value = Number(settings.defaults && settings.defaults.weight) || 0;
  el('isPublic').checked = Number(settings.defaults && settings.defaults.property) !== 1;

  await fillCurrentPage();
  await loadCategories(false);
}

/** 显示浏览器实际分配的快捷键（被占用或未设置时如实提示） */
async function renderShortcut() {
  const label = el('shortcutLabel');
  if (!label) return;
  try {
    if (!ext.commands || !ext.commands.getAll) return;
    const list = await ext.commands.getAll();
    const cmd = (list || []).find(function (c) { return c.name === 'quick-add'; });
    if (cmd && cmd.shortcut) {
      label.textContent = cmd.shortcut;
      label.title = '打开快捷收藏的快捷键';
    } else {
      label.textContent = '未设置快捷键';
      label.title = '到扩展的快捷键设置里为「打开 OneNav 快捷收藏」分配一个组合键';
    }
  } catch (e) {}
}

/** 用当前标签页的标题 / 链接 / 描述预填表单 */
async function fillCurrentPage() {
  let tab = null;
  try {
    const tabs = await ext.tabs.query({ active: true, currentWindow: true });
    tab = tabs && tabs[0];
  } catch (e) {}

  if (!tab) return;

  el('url').value = tab.url || '';
  el('title').value = tab.title || '';

  if (!/^https?:\/\//i.test(tab.url || '')) {
    setStatus('当前页面不是普通网页，可以手动填写链接后再收藏。', 'warn');
  }

  try {
    const res = await ext.scripting.executeScript({
      target: { tabId: tab.id },
      func: function () {
        const meta = document.querySelector('meta[name="description"], meta[property="og:description"]');
        return {
          title: document.title || '',
          desc: meta ? (meta.getAttribute('content') || '').trim() : ''
        };
      }
    });
    const data = res && res[0] && res[0].result;
    if (!data) return;
    if (data.title && !el('title').value) el('title').value = data.title;
    if (data.desc && !el('desc').value) el('desc').value = data.desc.slice(0, 300);
  } catch (e) {
    // 特殊页面（PDF、内置页）无法注入脚本，忽略即可
  }
}

async function loadCategories(force) {
  const cache = settings.catsCache || { at: 0, site: '', list: [] };
  const fresh = cache.site === settings.site && cache.list && cache.list.length && (Date.now() - cache.at < CACHE_TTL);

  if (!force && fresh) {
    categories = cache.list;
    renderCategories();
    return;
  }

  const btn = el('refreshCatBtn');
  btn.disabled = true;
  btn.textContent = '加载中…';
  try {
    categories = await api.getCategories({ site: settings.site, token: settings.token });
    settings.catsCache = { at: Date.now(), site: settings.site, list: categories };
    try { await ext.storage.local.set({ catsCache: settings.catsCache }); } catch (e) {}
    renderCategories();
    el('catHint').hidden = true;
  } catch (e) {
    if (cache.list && cache.list.length) {
      categories = cache.list;
      renderCategories();
      setStatus('分类刷新失败，先用上次缓存：' + e.message, 'warn');
    } else {
      categories = [];
      renderCategories();
      showCatHint('分类加载失败：' + e.message);
    }
  } finally {
    btn.disabled = false;
    btn.textContent = '刷新';
  }
}

function renderCategories() {
  const select = el('cat');
  select.innerHTML = '';

  if (!categories.length) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '没有可用分类，请刷新或先去 OneNav 创建';
    select.appendChild(opt);
    select.disabled = true;
    if (!el('catHint').hidden) showCatHint('没有拿到分类，请点「刷新」重试。');
    return;
  }

  select.disabled = false;

  const parents = categories.filter(function (c) { return Number(c.fid) === 0; });
  const childrenOf = function (pid) {
    return categories.filter(function (c) { return Number(c.fid) === pid; });
  };

  const makeOption = function (cat, prefix) {
    const opt = document.createElement('option');
    opt.value = String(cat.id);
    const priv = Number(cat.property) === 1 ? '（私有）' : '';
    opt.textContent = prefix + cat.name + priv;
    opt.dataset.name = cat.name;
    return opt;
  };

  const append = function (cat, prefix) {
    select.appendChild(makeOption(cat, prefix));
    childrenOf(Number(cat.id)).forEach(function (child) {
      append(child, prefix + '　└ ');
    });
  };

  const roots = parents.length ? parents : categories;
  roots.forEach(function (cat) { append(cat, ''); });

  const wanted = String((settings.defaults && settings.defaults.fid) || '');
  if (wanted && select.querySelector('option[value="' + wanted + '"]')) {
    select.value = wanted;
  } else {
    select.selectedIndex = 0;
  }
}

function showCatHint(text) {
  const hint = el('catHint');
  hint.textContent = text;
  hint.hidden = false;
}

async function onSubmit(ev) {
  ev.preventDefault();
  if (saving) return;

  const title = el('title').value.trim();
  const url = el('url').value.trim();
  const fid = Number(el('cat').value);

  if (!fid) {
    setStatus('请先选择一个分类。', 'err');
    return;
  }
  if (!title) {
    setStatus('请填写标题。', 'err');
    el('title').focus();
    return;
  }
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(url)) {
    setStatus('链接需要以 http:// 或 https:// 开头。', 'err');
    el('url').focus();
    return;
  }

  const weightRaw = el('weight').value.trim();
  const weight = weightRaw === '' ? 0 : Math.max(0, Math.min(9999, parseInt(weightRaw, 10) || 0));

  saving = true;
  const btn = el('saveBtn');
  btn.disabled = true;
  btn.textContent = '正在收藏…';
  setStatus('');

  try {
    await api.addLink({ site: settings.site, token: settings.token }, {
      fid: fid,
      title: title,
      url: url,
      description: el('desc').value.trim(),
      weight: weight,
      property: el('isPublic').checked ? 0 : 1
    });

    const selected = el('cat').selectedOptions && el('cat').selectedOptions[0];
    const catName = (selected && selected.dataset.name) || '所选分类';
    setStatus('已收藏到「' + catName + '」' + (el('isPublic').checked ? '' : '（私有）'), 'ok');
    btn.textContent = '已收藏 ✓';
    setTimeout(function () {
      btn.textContent = '再收藏一次';
      btn.disabled = false;
      saving = false;
    }, 1400);
  } catch (err) {
    setStatus((err && err.message) || '收藏失败', 'err');
    if (err && err.code === -1007) loadCategories(true);
    btn.textContent = '收藏到 OneNav';
    btn.disabled = false;
    saving = false;
  }
}

function setStatus(text, kind) {
  const box = el('status');
  if (!text) {
    box.hidden = true;
    box.textContent = '';
    return;
  }
  box.hidden = false;
  box.className = 'status ' + (kind || '');
  box.textContent = text;
}

function openSite() {
  const site = api.normalizeSite(settings.site);
  if (!site) {
    ext.runtime.openOptionsPage();
    return;
  }
  ext.tabs.create({ url: site });
}
