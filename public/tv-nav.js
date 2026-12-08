/* 电视遥控器导航：方向键在卡片间移动，OK 确认，返回键回退。
 * 适配本站真实 DOM：
 *  - 首页卡片点击层：.card 内的 [role="button"]（聚合卡）/ .card[role="button"]（单卡）
 *  - 多源展开按钮：.card 里的原生 button
 *  - 详情弹窗：[role="dialog"] 内按钮（关闭/倒序/复制链接/剧集）
 *  - 播放页：Artplayer（hotkey 已关），video 标签直接控制
 *  - 直播页列表有自己的 ↑↓ 处理（[data-channel-list]），此处让行
 * Tizen 键码：37-40 方向，13 OK，10009 返回
 */
(function () {
  'use strict';

  var marked = null; // 当前高亮元素
  var lastIdx = 0;   // 上次聚焦在列表中的位置

  function visible(els) {
    return els.filter(function (e) {
      var r = e.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && e.offsetParent !== null;
    });
  }

  // 首页可聚焦目标：卡片点击层 + 已展开的来源按钮，按 DOM 顺序（来源按钮紧跟其卡片）
  function gridTargets() {
    return visible([].slice.call(document.querySelectorAll(
      '.card[role="button"], .card [role="button"], .card button'
    ))).filter(function (e) { return !e.closest('[role="dialog"]'); });
  }

  function modalTargets() {
    return visible([].slice.call(document.querySelectorAll('[role="dialog"] button')));
  }

  function activeList() {
    return document.querySelector('[role="dialog"]') ? modalTargets() : gridTargets();
  }

  function video() {
    var v = document.querySelector('video');
    if (!v) return null;
    var r = v.getBoundingClientRect();
    return r.width > 100 && r.height > 80 ? v : null;
  }

  function inputFocused() {
    var a = document.activeElement;
    return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA');
  }

  function liveListFocused() {
    var a = document.activeElement;
    return !!(a && a.closest && a.closest('[data-channel-list]'));
  }

  function mark(el) {
    if (marked && marked !== el) {
      marked.style.outline = '';
      marked.style.transform = '';
    }
    marked = el;
    el.style.outline = '3px solid #f59e0b';
    el.style.outlineOffset = '2px';
    el.style.transform = 'scale(1.03)';
    try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} }
    el.scrollIntoView({ block: 'center', behavior: 'auto' });
  }

  function clearMark() {
    if (marked) { marked.style.outline = ''; marked.style.transform = ''; marked = null; }
  }

  function move(dir) { // -1 左 / +1 右
    var list = activeList();
    if (!list.length) return;
    if (marked && !marked.isConnected) { marked = null; } // React 重渲染后旧节点已脱离文档
    var i = marked ? list.indexOf(marked) : -1;
    if (i === -1) i = lastIdx < list.length ? lastIdx : 0;
    else i = Math.max(0, Math.min(list.length - 1, i + dir));
    lastIdx = i;
    mark(list[i]);
  }

  function moveRow(dir) { // -1 上 / +1 下，按行（Y 中心最近且跨过当前行）
    var list = activeList();
    if (!list.length) return;
    var i = marked ? list.indexOf(marked) : -1;
    if (i === -1) { move(1); return; }
    var cur = list[i].getBoundingClientRect();
    var cy = cur.top + cur.height / 2;
    var best = -1, bestD = Infinity;
    for (var k = 0; k < list.length; k++) {
      if (k === i) continue;
      var r = list[k].getBoundingClientRect();
      var ky = r.top + r.height / 2;
      if (dir === 1 ? ky <= cy + 4 : ky >= cy - 4) continue; // 必须真的跨行
      var d = Math.abs(ky - cy);
      if (d < bestD) { bestD = d; best = k; }
    }
    if (best >= 0) { lastIdx = best; mark(list[best]); return; }
    // 已在第一行再按上 → 跳到搜索框
    if (dir === -1) {
      var si = document.querySelector('input[type="text"], input[type="search"]');
      if (si && visible([si]).length) { clearMark(); si.focus(); si.select && si.select(); }
    }
  }

  function okKey() {
    // 输入框聚焦时交给原生（表单回车提交 / 电视屏幕键盘）
    if (inputFocused()) return;
    var v = video();
    if (v && !document.querySelector('[role="dialog"]')) {
      v.paused ? v.play() : v.pause();
      return;
    }
    var list = activeList();
    if (!list.length) return;
    var el = marked && list.indexOf(marked) !== -1 ? marked : (list[lastIdx] || list[0]);
    if (!el) return;
    // 多源卡的点击层带 aria-expanded（展开前也存在）；用有无 button 判断会漏掉未展开状态
    var isMultiCard = el.getAttribute && el.getAttribute('aria-expanded') !== null;
    el.click();
    if (isMultiCard) {
      // React 展开渲染是异步的：稍后把锚点移到本卡区域内的第一个来源按钮
      setTimeout(function () {
        if (marked !== el) return; // 用户已按了别的键，不抢焦点
        var l2 = activeList();
        for (var i = 0; i < l2.length; i++) {
          var b = l2[i];
          if (b.tagName === 'BUTTON' && el.compareDocumentPosition(b) & 4 /* FOLLOWING */) {
            lastIdx = i;
            break;
          }
        }
        clearMark();
      }, 80);
    }
  }

  function seek(sec) {
    var v = video();
    if (v && isFinite(v.duration)) {
      v.currentTime = Math.max(0, Math.min(v.duration - 0.5, v.currentTime + sec));
    }
  }

  function backKey() {
    var v = video();
    // 全屏播放 → 先退全屏
    if (document.fullscreenElement) { document.exitFullscreen().catch(function () {}); return; }
    // 详情弹窗 → 点关闭
    var closeBtn = document.querySelector('[role="dialog"] button[aria-label="关闭"]');
    if (closeBtn) { closeBtn.click(); clearMark(); return; }
    // 播放页 → 回首页
    if (location.pathname === '/watch' && history.length > 1) { history.back(); clearMark(); return; }
    if (history.length > 1) history.back();
  }

  function keyOf(e) {
    if (e.keyCode) return e.keyCode;
    var map = { ArrowLeft: 37, ArrowRight: 39, ArrowUp: 38, ArrowDown: 40, Enter: 13 };
    return map[e.key] || 0;
  }

  document.addEventListener('keydown', function (e) {
    var k = keyOf(e);
    var back = k === 10009 || e.key === 'GoBack' || e.key === 'BrowserBack';

    if (back) { e.preventDefault(); e.stopPropagation(); backKey(); return; }
    if (liveListFocused()) return; // 直播页自带导航

    if (k === 13) { e.preventDefault(); e.stopPropagation(); okKey(); return; }

    var v = video();
    var onWatch = !!v && !document.querySelector('[role="dialog"]');

    if (k === 37 || k === 39) {
      if (inputFocused()) return; // 输入框里移动光标
      e.preventDefault();
      if (onWatch) seek(k === 37 ? -10 : 10);
      else move(k === 37 ? -1 : 1);
      return;
    }
    if (k === 38 || k === 40) {
      if (inputFocused()) { document.activeElement.blur(); clearMark(); e.preventDefault(); return; }
      e.preventDefault();
      if (onWatch) return; // 播放页上下键不占用
      moveRow(k === 38 ? -1 : 1);
    }
  }, true);
})();
