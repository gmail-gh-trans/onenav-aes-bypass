'use strict';

// Chromium 的 Service Worker 需要手动加载依赖；Firefox 的 event page 由 manifest 的 scripts 顺序加载
if (typeof importScripts === 'function') {
  try { importScripts('api.js'); } catch (e) {}
}

const ext = typeof browser !== 'undefined' ? browser : chrome;
const MENU_ID = 'onenav-quick-add';
const STORE_DEFAULTS = {
  site: '',
  token: '',
  defaults: { fid: 0, property: 0, weight: 0 },
  defaultCatName: ''
};

function getSettings() {
  return ext.storage.local.get(STORE_DEFAULTS);
}

function openOptions() {
  try { ext.runtime.openOptionsPage(); } catch (e) {}
}

function notify(title, message) {
  try {
    const p = ext.notifications.create({
      type: 'basic',
      iconUrl: ext.runtime.getURL('icons/icon128.png'),
      title: title,
      message: message
    });
    if (p && typeof p.catch === 'function') p.catch(function () {});
  } catch (e) {}
}

let menuTimer = null;
function scheduleMenu() {
  clearTimeout(menuTimer);
  menuTimer = setTimeout(ensureMenu, 50);
}

async function ensureMenu() {
  let s;
  try { s = await getSettings(); } catch (e) { s = STORE_DEFAULTS; }
  const cat = s.defaultCatName ? '（' + s.defaultCatName + '）' : '';
  const title = '收藏到 OneNav' + cat;
  try { await ext.contextMenus.removeAll(); } catch (e) {}
  try {
    ext.contextMenus.create({
      id: MENU_ID,
      title: title,
      contexts: ['page', 'link', 'image', 'video', 'audio']
    }, function () { void ext.runtime.lastError; });
  } catch (e) {}
}

ext.runtime.onInstalled.addListener(function (details) {
  scheduleMenu();
  if (details && details.reason === 'install') openOptions();
});
ext.runtime.onStartup.addListener(scheduleMenu);
ext.storage.onChanged.addListener(function (changes, area) {
  if (area !== 'local') return;
  if (changes.site || changes.token || changes.defaults || changes.defaultCatName) scheduleMenu();
});
scheduleMenu();

ext.contextMenus.onClicked.addListener(function (info, tab) {
  if (info.menuItemId === MENU_ID) handleQuickAdd(info, tab);
});

// 快捷键：优先用 action.openPopup 打开弹窗，浏览器不支持时退化为打开独立页面
if (ext.commands && ext.commands.onCommand) {
  ext.commands.onCommand.addListener(function (command) {
    if (command === 'quick-add') openQuickAdd();
  });
}

async function openQuickAdd() {
  try {
    if (ext.action && typeof ext.action.openPopup === 'function') {
      await ext.action.openPopup();
      return;
    }
  } catch (e) {}
  try {
    await ext.tabs.create({ url: ext.runtime.getURL('popup.html') });
  } catch (e) {}
}

async function handleQuickAdd(info, tab) {
  const s = await getSettings();
  if (!s.site || !s.token) {
    notify('OneNav 还没有配置', '请先在设置里填写服务器地址和 API Token。');
    openOptions();
    return;
  }
  const fid = Number(s.defaults && s.defaults.fid) || 0;
  if (!fid) {
    notify('还没有选择默认分类', '请先到设置里选一个默认收藏分类。');
    openOptions();
    return;
  }

  const url = info.linkUrl || info.srcUrl || info.pageUrl || (tab && tab.url) || '';
  let title = (info.linkText || (tab && tab.title) || '').trim();
  if (!title) {
    try { title = new URL(url).hostname; } catch (e) { title = url; }
  }
  if (!url) {
    notify('收藏失败', '没有拿到当前页面的链接。');
    return;
  }

  try {
    await OneNavApi.addLink({ site: s.site, token: s.token }, {
      fid: fid,
      title: title.slice(0, 200),
      url: url,
      description: '',
      weight: Number(s.defaults.weight) || 0,
      property: Number(s.defaults.property) || 0
    });
    notify('已收藏到 OneNav', title.slice(0, 90));
  } catch (err) {
    notify('收藏失败', (err && err.message) || '未知错误');
  }
}
