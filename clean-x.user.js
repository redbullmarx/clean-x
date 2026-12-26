// ==UserScript==
// @name         Clean X (Default Following + Minimal UI)
// @namespace    https://github.com/redbullmarx/clean-x
// @version      1.4.0
// @description  Default X/Twitter Home to Following, keep only For you & Following tabs, trim left sidebar, and hide Subscribe to Premium, What's happening, & Who to follow.
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-idle
// @grant        none
// ==/UserScript==

(() => {
  'use strict';

  const HIDDEN_ATTR = 'data-xclean-hidden';
  const SCOPE_ATTR = 'data-xclean-scope';
  const SETTINGS_ATTR = 'data-xclean-settings';
  const HOME_TABLIST_ATTR = 'data-xclean-home-tablist';
  const HOME_TAB_ATTR = 'data-xclean-home-tab';

  // X's native gear icon path for the Settings link (used if Settings is hidden inside "More")
  const SETTINGS_GEAR_PATH =
    'M10.54 1.75h2.92l1.57 2.36c.11.17.32.25.53.21l2.53-.59 2.17 2.17-.58 2.54c-.05.2.04.41.21.53l2.36 1.57v2.92l-2.36 1.57c-.17.12-.26.33-.21.53l.58 2.54-2.17 2.17-2.53-.59c-.21-.04-.42.04-.53.21l-1.57 2.36h-2.92l-1.58-2.36c-.11-.17-.32-.25-.52-.21l-2.54.59-2.17-2.17.58-2.54c.05-.2-.03-.41-.21-.53l-2.35-1.57v-2.92L4.1 8.97c.18-.12.26-.33.21-.53L3.73 5.9 5.9 3.73l2.54.59c.2.04.41-.04.52-.21l1.58-2.36zm1.07 2l-.98 1.47C10.05 6.08 9 6.5 7.99 6.27l-1.46-.34-.6.6.33 1.46c.24 1.01-.18 2.07-1.05 2.64l-1.46.98v.78l1.46.98c.87.57 1.29 1.63 1.05 2.64l-.33 1.46.6.6 1.46-.34c1.01-.23 2.06.19 2.64 1.05l.98 1.47h.78l.97-1.47c.58-.86 1.63-1.28 2.65-1.05l1.45.34.61-.6-.34-1.46c-.23-1.01.18-2.07 1.05-2.64l1.47-.98v-.78l-1.47-.98c-.87-.57-1.28-1.63-1.05-2.64l.34-1.46-.61-.6-1.45.34c-1.02.23-2.07-.19-2.65-1.05l-.97-1.47h-.78zM12 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5c.82 0 1.5-.67 1.5-1.5s-.68-1.5-1.5-1.5zM8.5 12c0-1.93 1.56-3.5 3.5-3.5 1.93 0 3.5 1.57 3.5 3.5s-1.57 3.5-3.5 3.5c-1.94 0-3.5-1.57-3.5-3.5z';

  function injectStyle() {
    if (document.getElementById('xclean-style')) return;
    const style = document.createElement('style');
    style.id = 'xclean-style';
    style.textContent = `
      [${HIDDEN_ATTR}="true"] { display: none !important; }
      [${HOME_TABLIST_ATTR}="true"] { width: 100% !important; min-width: 100% !important; }
      [${HOME_TAB_ATTR}="true"] { flex: 1 1 0% !important; }

      /* Instant CSS hide for X's 2026 Custom Timelines extra tabs & "+" button */
      [role="tablist"]:has([data-pinned-timeline="for-you"]) > [role="tab"]:not([data-pinned-timeline="for-you"]):not([data-pinned-timeline="following"]),
      header[data-page-header] button[aria-label="Manage timelines"] {
        display: none !important;
      }
    `;
    (document.head || document.documentElement).appendChild(style);
  }

  function normalizeText(value) {
    return (value || '').replace(/\s+/g, ' ').trim().toLowerCase();
  }

  // Strip X's invisible aria-hidden duplicate sizer spans before reading tab text
  function getVisibleLabel(el) {
    if (!el) return '';
    const clone = el.cloneNode(true);
    clone
      .querySelectorAll('[aria-hidden="true"], .invisible, .sr-only')
      .forEach((n) => n.remove());
    return normalizeText(clone.textContent);
  }

  function getPathname(anchor) {
    const href = anchor?.getAttribute('href');
    if (!href) return '';
    try {
      return new URL(href, location.origin).pathname.replace(/\/+$/, '') || '/';
    } catch {
      return '';
    }
  }

  function setHidden(el, hidden, scope) {
    if (!el) return;
    if (hidden) {
      if (el.getAttribute(HIDDEN_ATTR) !== 'true') {
        el.setAttribute(HIDDEN_ATTR, 'true');
      }
      if (scope && el.getAttribute(SCOPE_ATTR) !== scope) {
        el.setAttribute(SCOPE_ATTR, scope);
      }
    } else {
      if (el.hasAttribute(HIDDEN_ATTR)) el.removeAttribute(HIDDEN_ATTR);
      if (el.hasAttribute(SCOPE_ATTR)) el.removeAttribute(SCOPE_ATTR);
    }
  }

  function isHomePath(pathname = location.pathname) {
    return pathname === '/home' || pathname === '/';
  }

  function isForYouTab(el) {
    if (!el) return false;
    if (el.getAttribute('data-pinned-timeline') === 'for-you') return true;
    return getVisibleLabel(el) === 'for you';
  }

  function isFollowingTab(el) {
    if (!el) return false;
    if (el.getAttribute('data-pinned-timeline') === 'following') return true;
    const label = getVisibleLabel(el);
    return label === 'following' || label.startsWith('following ');
  }

  function findHomeTabContext() {
    if (!isHomePath()) return null;

    const tablists = Array.from(document.querySelectorAll('[role="tablist"]'));
    for (const tablist of tablists) {
      const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
      const forYouEl = tabs.find(isForYouTab);
      const followingEl = tabs.find(isFollowingTab);
      if (forYouEl && followingEl) {
        return { tablist, forYouEl, followingEl };
      }
    }
    return null;
  }

  // ---------------------------------------------------------------------------
  // 1. Default Home timeline to the "Following" tab
  // ---------------------------------------------------------------------------
  let lastPath = location.pathname;
  let switchedThisHomeVisit = false;
  let switchAttempts = 0;
  let lastClickTime = 0;

  // Respect manual clicks on tabs so the script doesn't fight you if you click "For you"
  document.addEventListener(
    'click',
    (event) => {
      if (!event.isTrusted || !isHomePath()) return;
      const tab = event.target?.closest?.('[role="tab"]');
      if (tab) {
        switchedThisHomeVisit = true;
      }
    },
    true
  );

  function ensureFollowingTab() {
    if (location.pathname !== lastPath) {
      lastPath = location.pathname;
      switchedThisHomeVisit = false;
      switchAttempts = 0;
    }

    if (!isHomePath() || switchedThisHomeVisit || switchAttempts > 20) return;

    const ctx = findHomeTabContext();
    if (!ctx) return;

    const { followingEl } = ctx;
    if (
      followingEl.getAttribute('aria-selected') === 'true' ||
      followingEl.hasAttribute('data-active')
    ) {
      switchedThisHomeVisit = true;
      return;
    }

    const now = Date.now();
    if (now - lastClickTime < 400) return;
    lastClickTime = now;
    switchAttempts += 1;

    followingEl.click();
  }

  // ---------------------------------------------------------------------------
  // 2. Home top tabs: keep only "For you" and "Following" (hide Politics/Business/Tech/+)
  // ---------------------------------------------------------------------------
  function resetHomeTabCleanup() {
    document.querySelectorAll(`[${SCOPE_ATTR}="home-tabs"]`).forEach((el) => {
      setHidden(el, false);
    });
    document.querySelectorAll(`[${HOME_TABLIST_ATTR}]`).forEach((el) => {
      el.removeAttribute(HOME_TABLIST_ATTR);
    });
    document.querySelectorAll(`[${HOME_TAB_ATTR}]`).forEach((el) => {
      el.removeAttribute(HOME_TAB_ATTR);
    });
  }

  function cleanHomeTabs() {
    if (!isHomePath()) {
      resetHomeTabCleanup();
      return;
    }

    const ctx = findHomeTabContext();
    if (!ctx) return;

    const { tablist, forYouEl, followingEl } = ctx;

    if (tablist.getAttribute(HOME_TABLIST_ATTR) !== 'true') {
      tablist.setAttribute(HOME_TABLIST_ATTR, 'true');
    }

    // Hide every tab inside tablist except "For you" and "Following"
    for (const child of Array.from(tablist.children)) {
      const isKept =
        child === forYouEl ||
        child === followingEl ||
        child.contains(forYouEl) ||
        child.contains(followingEl);

      if (isKept) {
        setHidden(child, false);
        if (child.getAttribute(HOME_TAB_ATTR) !== 'true') {
          child.setAttribute(HOME_TAB_ATTR, 'true');
        }
      } else {
        if (child.hasAttribute(HOME_TAB_ATTR)) {
          child.removeAttribute(HOME_TAB_ATTR);
        }
        setHidden(child, true, 'home-tabs');
      }
    }

    // Hide the "+" ("Manage timelines") button next to tablist
    const row = tablist.parentElement;
    if (row) {
      for (const sibling of Array.from(row.children)) {
        if (sibling === tablist || sibling.contains(tablist)) continue;
        setHidden(sibling, true, 'home-tabs');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 3. Left sidebar: keep only Home, Explore, Notifications, History, Profile, Settings
  // ---------------------------------------------------------------------------
  function findPrimaryNav() {
    const candidates = Array.from(
      document.querySelectorAll('header[role="banner"] nav, nav[aria-label="Primary"], nav[role="navigation"]')
    );

    return (
      candidates.find((nav) => {
        if (nav.querySelector('[role="tablist"]')) return false;
        return Boolean(
          nav.querySelector(
            'a[href="/home"], a[href$="/home"], [data-testid="AppTabBar_Home_Link"]'
          )
        );
      }) || null
    );
  }

  function classifyNavControl(control) {
    if (!control) return null;
    if (control.hasAttribute(SETTINGS_ATTR)) return 'settings';

    const path = getPathname(control);
    const testId = control.getAttribute('data-testid') || '';
    const aria = normalizeText(control.getAttribute('aria-label'));
    const text = normalizeText(control.textContent);

    if (path === '/home' || testId === 'AppTabBar_Home_Link' || aria === 'home' || text === 'home') {
      return 'home';
    }
    if (
      path === '/explore' ||
      path === '/search' ||
      testId === 'AppTabBar_Explore_Link' ||
      aria === 'explore' ||
      text === 'explore'
    ) {
      return 'explore';
    }
    if (
      path === '/notifications' ||
      path.startsWith('/notifications/') ||
      testId === 'AppTabBar_Notifications_Link' ||
      aria === 'notifications' ||
      aria.startsWith('notifications ') ||
      text === 'notifications'
    ) {
      return 'notifications';
    }
    if (
      path === '/i/history' ||
      testId === 'AppTabBar_History_Link' ||
      aria === 'history' ||
      text === 'history'
    ) {
      return 'history';
    }
    if (testId === 'AppTabBar_Profile_Link' || aria === 'profile' || text === 'profile') {
      return 'profile';
    }
    if (
      path === '/settings' ||
      path.startsWith('/settings/') ||
      aria === 'settings' ||
      aria === 'settings and privacy' ||
      text === 'settings' ||
      text === 'settings and privacy'
    ) {
      return 'settings';
    }

    return null;
  }

  function collectNavItems(container) {
    const items = [];
    for (const child of Array.from(container.children)) {
      if (child.matches('a, button')) {
        items.push({ el: child, control: child, parent: container });
        continue;
      }
      const controls = child.querySelectorAll('a, button');
      if (controls.length === 1) {
        items.push({ el: child, control: controls[0], parent: container });
      } else if (controls.length > 1) {
        items.push(...collectNavItems(child));
      } else {
        items.push({ el: child, control: null, parent: container });
      }
    }
    return items;
  }

  function hasVisibleText(el) {
    return normalizeText(el?.textContent).length > 0;
  }

  function replaceFirstTextNode(root, newText) {
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let node;
    while ((node = walker.nextNode())) {
      if (node.nodeValue && node.nodeValue.trim().length > 0) {
        node.nodeValue = newText;
        return true;
      }
    }
    return false;
  }

  function buildSettingsItem(templateItem) {
    const clone = templateItem.el.cloneNode(true);
    const link = clone.matches('a') ? clone : clone.querySelector('a');
    if (!link) return null;

    clone.removeAttribute(HIDDEN_ATTR);
    link.removeAttribute(HIDDEN_ATTR);
    link.setAttribute(SETTINGS_ATTR, 'true');
    link.setAttribute('data-xclean-has-text', String(hasVisibleText(templateItem.control)));
    link.setAttribute('href', '/settings');
    link.setAttribute('aria-label', 'Settings');
    link.setAttribute('title', 'Settings');
    link.removeAttribute('data-testid');
    link.removeAttribute('aria-current');
    link.removeAttribute('aria-selected');
    link.removeAttribute('id');

    const svg = link.querySelector('svg');
    if (svg) {
      svg.setAttribute('viewBox', '0 0 24 24');
      svg.setAttribute('aria-hidden', 'true');
      svg.setAttribute('fill', 'currentColor');
      svg.innerHTML = `<g><path d="${SETTINGS_GEAR_PATH}"></path></g>`;
    }

    replaceFirstTextNode(link, 'Settings');
    return clone;
  }

  function cleanLeftSidebar() {
    const nav = findPrimaryNav();
    if (!nav) return;

    const items = collectNavItems(nav);
    const allowedItems = [];
    let hasNativeSettings = false;
    let injectedSettings = null;

    for (const item of items) {
      if (!item.control) continue;

      const kind = classifyNavControl(item.control);
      item.kind = kind;

      if (item.control.hasAttribute(SETTINGS_ATTR)) {
        injectedSettings = item;
        continue;
      }

      if (kind) {
        if (kind === 'settings') hasNativeSettings = true;
        allowedItems.push(item);
        setHidden(item.el, false);
      } else {
        setHidden(item.el, true, 'left-nav');
      }
    }

    if (hasNativeSettings) {
      if (injectedSettings) injectedSettings.el.remove();
      return;
    }

    const templateItem =
      allowedItems.find((i) => i.kind === 'explore' && location.pathname !== '/explore') ||
      allowedItems.find((i) => i.kind === 'history' && location.pathname !== '/i/history') ||
      allowedItems.find((i) => i.kind === 'home' && location.pathname !== '/home') ||
      allowedItems.find((i) => i.kind === 'explore' || i.kind === 'home');

    if (!templateItem) return;

    const templateHasText = String(hasVisibleText(templateItem.control));
    if (injectedSettings) {
      if (injectedSettings.control.getAttribute('data-xclean-has-text') === templateHasText) {
        return;
      }
      injectedSettings.el.remove();
    }

    const settingsEl = buildSettingsItem(templateItem);
    if (settingsEl) {
      templateItem.parent.appendChild(settingsEl);
    }
  }

  // ---------------------------------------------------------------------------
  // 4. Right sidebar: remove "Subscribe to Premium", "What's happening", & "Who to follow"
  // ---------------------------------------------------------------------------
  function findRightSidebar() {
    const legacy = document.querySelector('[data-testid="sidebarColumn"]');
    if (legacy) return legacy;

    const asides = Array.from(document.querySelectorAll('aside'));
    return (
      asides.find((aside) => {
        if (aside.closest('main, [role="main"], header, [role="dialog"]')) return false;
        if (aside.querySelector('a[href="/home"], a[href$="/home"]')) return false;
        return Boolean(
          aside.querySelector(
            'form[role="search"], input[type="search"], a[href^="/i/premium"], section, [data-who-to-follow]'
          )
        );
      }) || null
    );
  }

  function containsProtectedSidebarModule(node) {
    if (!node) return true;
    if (
      node.querySelector(
        'form[role="search"], input[type="search"], [data-testid="SearchBox_Search_Input"], [data-testid="news_sidebar"]'
      )
    ) {
      return true;
    }
    const headings = Array.from(node.querySelectorAll('h1, h2, h3')).map((h) =>
      normalizeText(h.textContent)
    );
    return headings.some((h) => h === "today's news" || h === 'today’s news');
  }

  function findSidebarCardSlot(el, sidebar) {
    if (!el || !sidebar || !sidebar.contains(el)) return null;

    const semanticCard = el.closest('section, aside');
    let node =
      semanticCard && semanticCard !== sidebar && sidebar.contains(semanticCard)
        ? semanticCard
        : el;

    if (node === semanticCard) {
      while (
        node.parentElement &&
        node.parentElement !== sidebar &&
        node.parentElement.children.length === 1
      ) {
        node = node.parentElement;
      }
    } else {
      while (node.parentElement && node.parentElement !== sidebar) {
        const parent = node.parentElement;
        if (
          containsProtectedSidebarModule(parent) ||
          parent.querySelector('nav[aria-label="Footer"], a[href*="/tos"]') ||
          parent.querySelectorAll('section, aside').length > 1
        ) {
          break;
        }
        node = parent;
      }
    }

    if (!node || node === sidebar || containsProtectedSidebarModule(node)) {
      return null;
    }
    return node;
  }

  function cleanRightSidebar() {
    const sidebar = findRightSidebar();
    if (!sidebar) return;

    const targets = new Set();

    // Match "Subscribe to Premium" card
    sidebar
      .querySelectorAll(
        'aside[aria-label*="Subscribe to Premium" i], [data-testid="super-upsell-UpsellCardRenderProperties"], a[href^="/i/premium_sign_up"], a[href*="/i/premium_sign_up"]'
      )
      .forEach((el) => targets.add(el));

    // Match "What's happening" card
    sidebar
      .querySelectorAll(
        '[data-testid="trend"], a[href*="src=trend_click"], section[aria-label*="Trending" i], [aria-label="Timeline: Trending now"]'
      )
      .forEach((el) => {
        if (!el.closest('[data-testid="news_sidebar"]')) {
          targets.add(el);
        }
      });

    // Match "Who to follow" card
    sidebar
      .querySelectorAll(
        'aside[aria-label*="Who to follow" i], [data-who-to-follow], a[href^="/i/connect_people"]'
      )
      .forEach((el) => targets.add(el));

    // Heading fallback for all three cards
    sidebar.querySelectorAll('h1, h2, h3, [role="heading"]').forEach((heading) => {
      const text = normalizeText(heading.textContent);
      if (
        text === 'subscribe to premium' ||
        text === "what's happening" ||
        text === 'what’s happening' ||
        text === 'who to follow'
      ) {
        targets.add(heading);
      }
    });

    for (const target of targets) {
      const slot = findSidebarCardSlot(target, sidebar);
      if (slot) {
        setHidden(slot, true, 'right-sidebar');
      }
    }
  }

  // ---------------------------------------------------------------------------
  // 5. Observe SPA route changes and DOM updates
  // ---------------------------------------------------------------------------
  let scheduled = false;
  function scheduleRun() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      injectStyle();
      ensureFollowingTab();
      cleanHomeTabs();
      cleanLeftSidebar();
      cleanRightSidebar();
    });
  }

  for (const method of ['pushState', 'replaceState']) {
    const original = history[method];
    history[method] = function (...args) {
      const result = original.apply(this, args);
      scheduleRun();
      return result;
    };
  }
  window.addEventListener('popstate', scheduleRun);
  window.addEventListener('resize', scheduleRun);

  const observer = new MutationObserver(scheduleRun);
  observer.observe(document.documentElement, { childList: true, subtree: true });

  scheduleRun();
  let warmupTicks = 0;
  const warmup = setInterval(() => {
    scheduleRun();
    if (++warmupTicks >= 10) clearInterval(warmup);
  }, 500);
})();
