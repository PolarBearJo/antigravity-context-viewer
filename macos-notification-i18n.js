(function () {
  'use strict';
  /**
   * macOS 调度中心 / Web Notification 独立汉化运行时 (macos-notification-i18n.js)
   *
   * 设计约束：
   * 1. 仅拦截 React root 上的 core.notificationService.sendNotification 与全局 Notification 构造器；
   * 2. 零 DOM 遍历 / 零 MutationObserver，宿主整页 UI 汉化完全交由 Obsidian Prism 负责；
   * 3. 绝不写入 window.__AGY_I18N_INITIALIZED__ / __AGY_I18N_CONFIG__ / __AGY_I18N_DATA__，
   *    避免触发 Prism host-i18n 的 Auto-Yield 退让。
   */

  var root = typeof globalThis !== 'undefined'
    ? globalThis
    : (typeof window !== 'undefined' ? window : (typeof self !== 'undefined' ? self : this));

  var NOTIFICATION_TITLE_EXACT = {
    'Requesting your permission in Terminal:': '请求终端操作权限：',
    'Requesting your permission to open URL:': '请求打开链接权限：',
    'The agent has questions for you:': '智能体有多个问题需要您回答：',
    'The agent has a question for you:': '智能体有一个问题需要您回答：',
    'Requesting your permission:': '请求您的权限：',
    'Action requires your attention': '需要您的操作'
  };

  function getNotificationRuntimeConfig(targetRoot, options) {
    var optCfg = options && typeof options === 'object' ? options : null;
    var r = targetRoot || root;
    var rootCfg = r && typeof r.__AGY_NOTIFICATION_I18N_CONFIG__ === 'object'
      ? r.__AGY_NOTIFICATION_I18N_CONFIG__
      : null;
    return optCfg || rootCfg || { enabled: true, language: 'zh-CN' };
  }

  function isNotificationI18nEnabled(targetRoot) {
    var cfg = getNotificationRuntimeConfig(targetRoot);
    return cfg.enabled !== false && String(cfg.language || 'zh-CN').toLowerCase() !== 'en';
  }

  function translateNotificationTitle(title) {
    if (typeof title !== 'string') return title;
    var trimmed = title.trim();
    if (!trimmed) return title;

    if (Object.prototype.hasOwnProperty.call(NOTIFICATION_TITLE_EXACT, trimmed)) {
      return NOTIFICATION_TITLE_EXACT[trimmed];
    }

    var prefixMatch = trimmed.match(/^([^\r\n:]{1,40}:\s+)(.+)$/);
    if (prefixMatch && Object.prototype.hasOwnProperty.call(NOTIFICATION_TITLE_EXACT, prefixMatch[2])) {
      return prefixMatch[1] + NOTIFICATION_TITLE_EXACT[prefixMatch[2]];
    }

    return title;
  }

  function translateNotificationBody(body) {
    if (typeof body !== 'string') return body;
    var trimmed = body.trim();
    if (!trimmed) return body;

    if (/^Agent finished:\s*([\s\S]+)$/i.test(trimmed)) {
      return trimmed.replace(/^Agent finished:\s*([\s\S]+)$/i, '智能体已完成：$1');
    }
    if (/^Agent finished\.?$/i.test(trimmed)) {
      return '智能体已完成';
    }
    if (/^Command:\s*([\s\S]+)$/i.test(trimmed)) {
      return trimmed.replace(/^Command:\s*([\s\S]+)$/i, '命令：$1');
    }
    if (/^URL:\s*([\s\S]+)$/i.test(trimmed)) {
      return trimmed.replace(/^URL:\s*([\s\S]+)$/i, '链接：$1');
    }
    if (/^Click to respond to the questions\.?$/i.test(trimmed)) {
      return '点击回复这些问题。';
    }
    if (/^Click to respond to the question\.?$/i.test(trimmed)) {
      return '点击回复此问题。';
    }
    if (/^The agent is waiting for your input\.?$/i.test(trimmed)) {
      return '智能体正在等待您的输入。';
    }
    if (/^The agent has encountered an internal error\.?$/i.test(trimmed)) {
      return '智能体遇到了内部错误。';
    }
    return body;
  }

  function translateNotificationPayload(payload, options) {
    if (!payload || typeof payload !== 'object') return payload;
    var next = null;
    if (typeof payload.title === 'string') {
      var nextTitle = translateNotificationTitle(payload.title, options);
      if (nextTitle !== payload.title) {
        next = Object.assign({}, payload);
        next.title = nextTitle;
      }
    }
    if (typeof payload.body === 'string') {
      var nextBody = translateNotificationBody(payload.body);
      if (nextBody !== payload.body) {
        if (!next) next = Object.assign({}, payload);
        next.body = nextBody;
      }
    }
    return next || payload;
  }

  function findNotificationServiceInReactRoot(targetDoc) {
    if (!targetDoc) return null;
    var candidates = [];
    try {
      if (typeof targetDoc.getElementById === 'function') {
        var byId = targetDoc.getElementById('root');
        if (byId) candidates.push(byId);
      }
    } catch (e) { }
    if (targetDoc.body) {
      if (targetDoc.body.firstElementChild) candidates.push(targetDoc.body.firstElementChild);
      if (targetDoc.body.firstChild && targetDoc.body.firstChild !== targetDoc.body.firstElementChild) {
        candidates.push(targetDoc.body.firstChild);
      }
      candidates.push(targetDoc.body);
    }

    var startFiber = null;
    for (var ci = 0; ci < candidates.length; ci++) {
      var el = candidates[ci];
      if (!el || typeof el !== 'object') continue;
      var keys = Object.keys(el);
      for (var ki = 0; ki < keys.length; ki++) {
        var k = keys[ki];
        if (k.indexOf('__reactContainer$') === 0 || k.indexOf('__reactFiber$') === 0) {
          startFiber = el[k];
          break;
        }
      }
      if (startFiber) break;
    }
    if (!startFiber || typeof startFiber !== 'object') return null;

    var queue = [startFiber];
    var visited = typeof WeakSet !== 'undefined' ? new WeakSet() : null;
    var steps = 0;
    var MAX_STEPS = 400;

    while (queue.length > 0 && steps < MAX_STEPS) {
      var fiber = queue.shift();
      if (!fiber || typeof fiber !== 'object') continue;
      if (visited) {
        if (visited.has(fiber)) continue;
        visited.add(fiber);
      }
      steps++;

      var mp = fiber.memoizedProps;
      if (mp && typeof mp === 'object') {
        var svcList = [
          mp.services && mp.services.core && mp.services.core.notificationService,
          mp.notificationService,
          mp.value && mp.value.notificationService,
          mp.value && mp.value.core && mp.value.core.notificationService
        ];
        for (var si = 0; si < svcList.length; si++) {
          var svc = svcList[si];
          if (svc && typeof svc === 'object' && typeof svc.sendNotification === 'function') {
            return svc;
          }
        }
      }

      if (fiber.child) queue.push(fiber.child);
      if (fiber.sibling) queue.push(fiber.sibling);
    }
    return null;
  }

  function wrapNotificationService(svc, targetRoot) {
    if (!svc || typeof svc.sendNotification !== 'function') return false;
    var proto = Object.getPrototypeOf(svc);
    var holder = null;
    if (proto && typeof proto.sendNotification === 'function') {
      var protoDesc = Object.getOwnPropertyDescriptor(proto, 'sendNotification');
      if (!protoDesc || protoDesc.writable !== false || protoDesc.configurable !== false) {
        holder = proto;
      }
    }
    if (!holder) {
      var ownDesc = Object.getOwnPropertyDescriptor(svc, 'sendNotification');
      if (!ownDesc || ownDesc.writable !== false || ownDesc.configurable !== false) {
        holder = svc;
      }
    }
    if (!holder || typeof holder.sendNotification !== 'function') return false;
    if (holder.sendNotification.__agyNotifWrapped) return true;

    var origSend = holder.sendNotification;
    var wrappedSend = function (payload) {
      var arg = payload;
      try {
        if (isNotificationI18nEnabled(targetRoot)) {
          arg = translateNotificationPayload(payload, getNotificationRuntimeConfig(targetRoot));
        }
      } catch (e) {
        arg = payload;
      }
      return origSend.call(this, arg);
    };
    wrappedSend.__agyNotifWrapped = true;
    wrappedSend.__agyOrigSendNotification = origSend;

    try {
      holder.sendNotification = wrappedSend;
      return holder.sendNotification === wrappedSend;
    } catch (e) {
      try {
        Object.defineProperty(holder, 'sendNotification', {
          value: wrappedSend,
          configurable: true,
          writable: true
        });
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  function wrapWebNotificationApi(targetRoot) {
    if (!targetRoot || typeof targetRoot.Notification !== 'function') return false;
    var OrigNotification = targetRoot.Notification;
    if (OrigNotification.__agyNotifWrapped) return true;
    var desc = Object.getOwnPropertyDescriptor(targetRoot, 'Notification');
    if (desc && desc.configurable === false && desc.writable === false) return false;

    var WrappedNotification = function (title, options) {
      var nextTitle = title;
      var nextOptions = options;
      try {
        if (isNotificationI18nEnabled(targetRoot)) {
          var cfg = getNotificationRuntimeConfig(targetRoot);
          if (typeof title === 'string') {
            nextTitle = translateNotificationTitle(title, cfg);
          }
          if (options && typeof options === 'object' && typeof options.body === 'string') {
            var nextBody = translateNotificationBody(options.body);
            if (nextBody !== options.body) {
              nextOptions = Object.assign({}, options, { body: nextBody });
            }
          }
        }
      } catch (e) {
        nextTitle = title;
        nextOptions = options;
      }
      return new OrigNotification(nextTitle, nextOptions);
    };
    WrappedNotification.prototype = OrigNotification.prototype;
    if (Object.setPrototypeOf) {
      try { Object.setPrototypeOf(WrappedNotification, OrigNotification); } catch (e) { }
    }
    try {
      Object.defineProperty(WrappedNotification, 'permission', {
        configurable: true,
        enumerable: true,
        get: function () { return OrigNotification.permission; }
      });
    } catch (e) { }
    if (typeof OrigNotification.requestPermission === 'function') {
      WrappedNotification.requestPermission = function () {
        return OrigNotification.requestPermission.apply(OrigNotification, arguments);
      };
    }
    if (typeof OrigNotification.maxActions !== 'undefined') {
      WrappedNotification.maxActions = OrigNotification.maxActions;
    }
    WrappedNotification.__agyNotifWrapped = true;
    WrappedNotification.__agyOrigNotification = OrigNotification;

    try {
      targetRoot.Notification = WrappedNotification;
      return targetRoot.Notification === WrappedNotification;
    } catch (e) {
      try {
        Object.defineProperty(targetRoot, 'Notification', {
          value: WrappedNotification,
          configurable: true,
          writable: true
        });
        return true;
      } catch (e2) {
        return false;
      }
    }
  }

  function installNotificationLocalization(targetRoot) {
    var r = targetRoot || root;
    if (!r) return false;
    r.__AGY_INSTALL_NOTIFICATION_I18N__ = installNotificationLocalization;
    r.__AGY_TRANSLATE_NOTIFICATION__ = translateNotificationPayload;

    try { wrapWebNotificationApi(r); } catch (e) { }

    var targetDoc = r.document || (typeof document !== 'undefined' ? document : null);
    var svc = findNotificationServiceInReactRoot(targetDoc);
    if (svc && wrapNotificationService(svc, r)) {
      r.__AGY_NOTIFICATION_I18N_HOOKED__ = true;
      if (r.__AGY_NOTIF_RETRY_TIMER__ && typeof clearTimeout === 'function') {
        clearTimeout(r.__AGY_NOTIF_RETRY_TIMER__);
        r.__AGY_NOTIF_RETRY_TIMER__ = null;
      }
      return true;
    }

    if (!r.__AGY_NOTIFICATION_I18N_HOOKED__ && !r.__AGY_NOTIF_RETRY_STARTED__ && typeof setTimeout === 'function') {
      r.__AGY_NOTIF_RETRY_STARTED__ = true;
      var delays = [400, 1200, 3000, 6000];
      var attempt = 0;
      var scheduleRetry = function () {
        if (r.__AGY_NOTIFICATION_I18N_HOOKED__ || attempt >= delays.length) return;
        var waitMs = delays[attempt++];
        r.__AGY_NOTIF_RETRY_TIMER__ = setTimeout(function () {
          r.__AGY_NOTIF_RETRY_TIMER__ = null;
          var curDoc = r.document || (typeof document !== 'undefined' ? document : null);
          var retrySvc = findNotificationServiceInReactRoot(curDoc);
          if (retrySvc && wrapNotificationService(retrySvc, r)) {
            r.__AGY_NOTIFICATION_I18N_HOOKED__ = true;
          } else if (!r.__AGY_NOTIFICATION_I18N_HOOKED__) {
            scheduleRetry();
          }
        }, waitMs);
      };
      scheduleRetry();
    }

    return Boolean(r.__AGY_NOTIFICATION_I18N_HOOKED__);
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
      NOTIFICATION_TITLE_EXACT: NOTIFICATION_TITLE_EXACT,
      getNotificationRuntimeConfig: getNotificationRuntimeConfig,
      isNotificationI18nEnabled: isNotificationI18nEnabled,
      translateNotificationTitle: translateNotificationTitle,
      translateNotificationBody: translateNotificationBody,
      translateNotificationPayload: translateNotificationPayload,
      findNotificationServiceInReactRoot: findNotificationServiceInReactRoot,
      wrapNotificationService: wrapNotificationService,
      wrapWebNotificationApi: wrapWebNotificationApi,
      installNotificationLocalization: installNotificationLocalization
    };
    return;
  }

  try {
    installNotificationLocalization(root);
  } catch (e) { }
})();
