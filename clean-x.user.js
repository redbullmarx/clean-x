// ==UserScript==
// @name         Clean X (Default Following + Minimal UI)
// @namespace    https://github.com/redbullmarx/clean-x
// @version      3.0.0
// @description  Default X/Twitter Home to Following, keep only For you & Following tabs, trim left sidebar, and hide Subscribe to Premium, What's happening, & Who to follow.
// @homepageURL  https://github.com/redbullmarx/clean-x
// @supportURL   https://github.com/redbullmarx/clean-x/issues
// @updateURL    https://github.com/redbullmarx/clean-x/releases/latest/download/clean-x.meta.js
// @downloadURL  https://github.com/redbullmarx/clean-x/releases/latest/download/clean-x.user.js
// @match        https://x.com/*
// @match        https://twitter.com/*
// @run-at       document-start
// @noframes
// @grant        none
// ==/UserScript==

/*
 * How it works
 *  - Everything the script hides is hidden by CSS, injected before the page paints.
 *  - Each run copies the page regions it cares about (left menu, right sidebar, Home
 *    tabs) into snapshots. Each snapshot node keeps `ref`, the element it came from.
 *  - `update` works out which data-xclean-* marks should exist and what else to do
 *    (click Following, add the Settings link), and returns those as effect objects.
 *    `reconcile` adds missing marks and removes stale ones; `boot` applies the effects.
 *  - Rules only apply once their anchor element is found, so when X changes its
 *    markup the page stays cluttered rather than breaking.
 *
 * Run `node --test` for the unit tests.
 */
(() => {
  'use strict';

  // ===========================================================================
  // LOGIC: works on page snapshots and returns the changes to make.
  // ===========================================================================

  // ---- Combinators -----------------------------------------------------------
  const freeze = Object.freeze;
  const pipe = (...fns) => (x) => fns.reduce((v, f) => f(v), x);
  const anyOf = (...preds) => (x) => preds.some((p) => p(x));
  /** First non-null result of f over list, without evaluating past it. */
  const firstSome = (list, f) => list.reduce((hit, x) => hit ?? f(x), null);
  /** Memoise a unary function on object identity. */
  const memo = (f) => {
    const cache = new WeakMap();
    return (k) => {
      if (!cache.has(k)) cache.set(k, f(k));
      return cache.get(k);
    };
  };

  // ---- Config & constants ----------------------------------------------------
  const DEFAULT_CONFIG = freeze({
    defaultToFollowing: true,
    followingDeadlineMs: 10_000, // stop trying to switch this long after entering Home
    followingRetryMs: 600,
    minimalHomeTabs: true,
    minimalLeftNav: true,
    leftNavKeep: freeze(['home', 'explore', 'notifications', 'history', 'profile', 'settings']),
    injectSettings: true,
    cleanRightSidebar: true,
    warnAfterMs: 15_000, // warn once if an anchor element is still missing after this
    hotkey: freeze({ code: 'KeyX', altKey: true, shiftKey: true }), // null to disable
    debug: false,
  });

  const ATTR = freeze({
    off: 'data-xclean-off', // on <html>: everything disabled
    hide: 'data-xclean-hide', // right-sidebar card slots
    tablist: 'data-xclean-home-tablist',
    keep: 'data-xclean-keep', // kept Home tabs
    homeExtra: 'data-xclean-home-extra', // "+" / Manage timelines
    navlist: 'data-xclean-navlist', // element whose children are the nav items
    settings: 'data-xclean-settings', // the injected Settings <a>
    injected: 'data-xclean-injected', // root of injected Settings item ("1"/"0" = labelled)
  });
  /** Marks managed by `reconcile`: present only while `update` asks for them. */
  const MANAGED = freeze([ATTR.hide, ATTR.tablist, ATTR.keep, ATTR.homeExtra, ATTR.navlist]);
  const STORAGE_KEY = 'xclean:off';

  const SETTINGS_GEAR_PATH =
    'M10.54 1.75h2.92l1.57 2.36c.11.17.32.25.53.21l2.53-.59 2.17 2.17-.58 2.54c-.05.2.04.41.21.53l2.36 1.57v2.92l-2.36 1.57c-.17.12-.26.33-.21.53l.58 2.54-2.17 2.17-2.53-.59c-.21-.04-.42.04-.53.21l-1.57 2.36h-2.92l-1.58-2.36c-.11-.17-.32-.25-.52-.21l-2.54.59-2.17-2.17.58-2.54c.05-.2-.03-.41-.21-.53l-2.35-1.57v-2.92L4.1 8.97c.18-.12.26-.33.21-.53L3.73 5.9 5.9 3.73l2.54.59c.2.04.41-.04.52-.21l1.58-2.36zm1.07 2l-.98 1.47C10.05 6.08 9 6.5 7.99 6.27l-1.46-.34-.6.6.33 1.46c.24 1.01-.18 2.07-1.05 2.64l-1.46.98v.78l1.46.98c.87.57 1.29 1.63 1.05 2.64l-.33 1.46.6.6 1.46-.34c1.01-.23 2.06.19 2.64 1.05l.98 1.47h.78l.97-1.47c.58-.86 1.63-1.28 2.65-1.05l1.45.34.61-.6-.34-1.46c-.23-1.01.18-2.07 1.05-2.64l1.47-.98v-.78l-1.47-.98c-.87-.57-1.28-1.63-1.05-2.64l.34-1.46-.61-.6-1.45.34c-1.02.23-2.07-.19-2.65-1.05l-.97-1.47h-.78zM12 10.5c-.83 0-1.5.67-1.5 1.5s.67 1.5 1.5 1.5c.82 0 1.5-.67 1.5-1.5s-.68-1.5-1.5-1.5zM8.5 12c0-1.93 1.56-3.5 3.5-3.5 1.93 0 3.5 1.57 3.5 3.5s-1.57 3.5-3.5 3.5c-1.94 0-3.5-1.57-3.5-3.5z';

  // ---- Selector DSL ------------------------------------------------------------
  // One definition, two interpreters: CSS text (stylesheet / querySelector) and
  // a predicate over snapshot trees. Keeps the two from ever drifting apart.
  const sel = (tag, ...attrs) => freeze({ tag, attrs: freeze(attrs) });
  const attr = (...attrs) => sel(null, ...attrs);
  const has = (name) => freeze([name, 'exists']);
  const eq = (name, value) => freeze([name, '=', value]);
  const starts = (name, value) => freeze([name, '^=', value]);
  const includes = (name, value, ci = false) => freeze([name, '*=', value, ci]);

  const toCss = ({ tag, attrs }) =>
    (tag ?? '') +
    attrs.map(([n, op, v, ci]) => (op === 'exists' ? `[${n}]` : `[${n}${op}"${v}"${ci ? ' i' : ''}]`)).join('');
  const cssList = (sels) => sels.map(toCss).join(', ');

  const OPS = freeze({
    exists: () => true,
    '=': (x, v) => x === v,
    '^=': (x, v) => x.startsWith(v),
    '*=': (x, v) => x.includes(v),
  });
  const matches = ({ tag, attrs }) => (node) =>
    isEl(node) &&
    (!tag || node.tag === tag) &&
    attrs.every(([n, op, v = '', ci]) => {
      const x = node.attrs[n];
      return x !== undefined && OPS[op](ci ? x.toLowerCase() : x, ci ? v.toLowerCase() : v);
    });
  const matchesAny = (sels) => anyOf(...sels.map(matches));

  // ---- Trees ---------------------------------------------------------------------
  // Element: { ref, tag, attrs, children }   Text: { text }
  const isEl = (n) => n != null && typeof n.tag === 'string';
  const isText = (n) => n != null && typeof n.text === 'string';
  const kids = (n) => (isEl(n) ? n.children : []);
  const elKids = (n) => kids(n).filter(isEl);

  /** Pre-order list of [node, ancestors] for every element, root first. */
  const walk = (n, ancestors = []) =>
    isEl(n) ? [[n, ancestors], ...elKids(n).flatMap((c) => walk(c, [...ancestors, n]))] : [];
  const descendants = (n) => elKids(n).flatMap((c) => [c, ...descendants(c)]);
  const find = (n, pred) => (!isEl(n) ? null : pred(n) ? n : firstSome(elKids(n), (c) => find(c, pred)));
  const findAll = (n, pred) => walk(n).map(([x]) => x).filter(pred);
  const contains = (a, b) => find(a, (n) => n === b) !== null; // inclusive, like Node.contains
  /** Nodes from root down to target (inclusive), or null. */
  const pathTo = (n, target) =>
    n === target
      ? [n]
      : firstSome(elKids(n), (c) => {
          const p = pathTo(c, target);
          return p && [n, ...p];
        });
  /** Child-index path (over all children, text included) to the first node matching pred. */
  const indexPath = (n, pred) =>
    pred(n)
      ? []
      : firstSome(
          kids(n).map((c, i) => [c, i]),
          ([c, i]) => {
            const p = indexPath(c, pred);
            return p && [i, ...p];
          }
        );
  const updateAt = (n, [i, ...rest], f) =>
    i === undefined ? f(n) : { ...n, children: n.children.map((c, j) => (j === i ? updateAt(c, rest, f) : c)) };
  const updateFirst = (pred, f) => (n) => {
    const p = indexPath(n, pred);
    return p ? updateAt(n, p, f) : n;
  };
  const mapElements = (f) => (n) => (isEl(n) ? f({ ...n, children: n.children.map(mapElements(f)) }) : n);
  const withAttrs = (patch) => (n) => ({ ...n, attrs: { ...n.attrs, ...patch } });
  const withoutAttrs = (names) => (n) => ({
    ...n,
    attrs: Object.fromEntries(Object.entries(n.attrs).filter(([k]) => !names.includes(k))),
  });

  /** Visible text, skipping X's aria-hidden sizer duplicates. */
  const isHiddenText = anyOf(matches(attr(eq('aria-hidden', 'true'))), (n) =>
    (n.attrs.class ?? '').split(/\s+/).includes('sr-only')
  );
  const rawText = (n) => (isText(n) ? n.text : isEl(n) && !isHiddenText(n) ? kids(n).map(rawText).join('') : '');
  const label = (n) => rawText(n).replace(/\s+/g, ' ').trim().toLowerCase();

  const pathname = (href) => {
    try {
      return new URL(href, 'https://x.com').pathname.replace(/\/+$/, '') || '/';
    } catch {
      return '';
    }
  };
  const isActivePath = (current, path) => current === path || current.startsWith(`${path}/`);
  const routeOf = (path) => (path === '/home' || path === '/' ? 'home' : 'other');

  // ---- Effects (changes to make; applied in boot) --------------------------------
  const fx = freeze({
    attr: (el, name, value) => freeze({ type: 'attr', el, name, value }), // value null = remove
    rootAttr: (name, value) => freeze({ type: 'rootAttr', name, value }),
    click: (el) => freeze({ type: 'click', el }),
    retry: (ms) => freeze({ type: 'retry', ms }),
    insert: (parent, tree, navigate) => freeze({ type: 'insert', parent, tree, navigate }),
    remove: (el) => freeze({ type: 'remove', el }),
    persist: (key, value) => freeze({ type: 'persist', key, value }),
    log: (level, msg) => freeze({ type: 'log', level, msg }),
    warn: (key, msg) => freeze({ type: 'warn', key, msg }), // deduped into `log` by update
  });

  // ---- Selectors -------------------------------------------------------------------
  const NAV = freeze({
    home: [sel('a', eq('href', '/home')), attr(eq('data-testid', 'AppTabBar_Home_Link'))],
    explore: [
      sel('a', eq('href', '/explore')),
      sel('a', starts('href', '/explore/')),
      attr(eq('data-testid', 'AppTabBar_Explore_Link')),
    ],
    notifications: [
      sel('a', eq('href', '/notifications')),
      sel('a', starts('href', '/notifications/')),
      attr(eq('data-testid', 'AppTabBar_Notifications_Link')),
    ],
    history: [sel('a', eq('href', '/i/history')), attr(eq('data-testid', 'AppTabBar_History_Link'))],
    profile: [attr(eq('data-testid', 'AppTabBar_Profile_Link')), sel('a', eq('aria-label', 'Profile'))],
    settings: [sel('a', eq('href', '/settings')), sel('a', starts('href', '/settings/')), attr(has(ATTR.settings))],
  });
  const navSels = (kinds) => kinds.flatMap((k) => NAV[k] ?? []);
  const NATIVE_SETTINGS = NAV.settings.slice(0, 2);

  const ANCHOR = sel('a');
  const BUTTON = sel('button');
  const SVG = sel('svg');
  const TAB = attr(eq('role', 'tab'));
  const INJECTED = attr(has(ATTR.injected));
  const NEWS = attr(eq('data-testid', 'news_sidebar'));
  const SECTIONISH = [sel('section'), sel('aside')];
  const HEADINGS = [sel('h1'), sel('h2'), sel('h3'), attr(eq('role', 'heading'))];
  const SIDEBAR_TARGETS = [
    // Subscribe to Premium
    sel('aside', includes('aria-label', 'Subscribe to Premium', true)),
    attr(eq('data-testid', 'super-upsell-UpsellCardRenderProperties')),
    sel('a', includes('href', '/i/premium_sign_up')),
    // What's happening
    attr(eq('data-testid', 'trend')),
    sel('a', includes('href', 'src=trend_click')),
    sel('section', includes('aria-label', 'Trending', true)),
    attr(eq('aria-label', 'Timeline: Trending now')),
    // Who to follow
    sel('aside', includes('aria-label', 'Who to follow', true)),
    attr(has('data-who-to-follow')),
    sel('a', starts('href', '/i/connect_people')),
  ];
  const SIDEBAR_HEADINGS = new Set(['subscribe to premium', "what's happening", 'what’s happening', 'who to follow']);
  const PROTECTED = [
    sel('form', eq('role', 'search')),
    sel('input', eq('type', 'search')),
    attr(eq('data-testid', 'SearchBox_Search_Input')),
    NEWS,
    sel('nav', eq('aria-label', 'Footer')),
    sel('a', includes('href', '/tos')),
  ];
  const TODAYS_NEWS = new Set(["today's news", 'today’s news']);

  // ---- Stylesheet ------------------------------------------------------------------
  const ON = `html:not([${ATTR.off}])`;
  const HIDE = '{ display: none !important; }';
  const navRootsCss = () => {
    const home = cssList(NAV.home);
    return [`header[role="banner"] nav:has(${home})`, `nav[aria-label="Primary"]:has(${home})`];
  };

  /** One selector per rule, so an unsupported selector only drops its own rule. */
  const buildCss = (config) => {
    const keep = cssList(navSels(config.leftNavKeep));
    return [
      `${ON} [${ATTR.hide}] ${HIDE}`,
      `html[${ATTR.off}] [${ATTR.injected}] ${HIDE}`,
      ...(config.minimalHomeTabs
        ? [
            // Instant, from X's own pinned-timeline markup (no JS needed)
            `${ON} [role="tablist"]:has([data-pinned-timeline="for-you"]) > [role="tab"]:not([data-pinned-timeline="for-you"]):not([data-pinned-timeline="following"]) ${HIDE}`,
            `${ON} header[data-page-header] button[aria-label="Manage timelines"] ${HIDE}`,
            // From reconciled marks (language/markup agnostic)
            `${ON} [${ATTR.tablist}] > :not([${ATTR.keep}]) ${HIDE}`,
            `${ON} [${ATTR.homeExtra}] ${HIDE}`,
            `${ON} [${ATTR.tablist}] { width: 100% !important; min-width: 100% !important; }`,
            `${ON} [${ATTR.tablist}] > [${ATTR.keep}] { flex: 1 1 0% !important; }`,
          ]
        : []),
      // Allowlist gated on the nav containing a Home link: fails open, never hides everything
      ...(config.minimalLeftNav
        ? [...navRootsCss(), `[${ATTR.navlist}]`].map((r) => `${ON} ${r} > :not(${keep}):not(:has(${keep})) ${HIDE}`)
        : []),
      // Instant hide of card contents; reconciled marks then collapse the card slot
      ...(config.cleanRightSidebar
        ? SIDEBAR_TARGETS.map((t) => `${ON} [data-testid="sidebarColumn"] ${toCss(t)}:not(${toCss(NEWS)} *) ${HIDE}`)
        : []),
    ].join('\n');
  };

  // ---- Feature: Home tabs ----------------------------------------------------------
  const pinned = (v) => matches(attr(eq('data-pinned-timeline', v)));
  const isForYou = anyOf(pinned('for-you'), (n) => label(n) === 'for you');
  const isFollowing = anyOf(pinned('following'), (n) => /^following\b/.test(label(n)));
  const isSelected = matchesAny([attr(eq('aria-selected', 'true')), attr(has('data-active'))]);

  /** candidates: [{ tablist: Tree, siblings: Tree[], inPrimary: boolean }] */
  const findHomeTabs = (candidates) => {
    const withTabs = candidates
      .map((c) => ({ ...c, tabs: findAll(c.tablist, matches(TAB)) }))
      .filter((c) => c.tabs.length >= 2);
    const semantic = firstSome(withTabs, (c) => {
      const forYou = c.tabs.find(isForYou);
      const following = c.tabs.find(isFollowing);
      return forYou && following && forYou !== following ? { ...c, forYou, following, how: 'semantic' } : null;
    });
    // Language-agnostic last resort: on Home, the first tablist in the primary
    // column is the timeline switcher, and For you / Following are its first two tabs.
    const positional = () => {
      const c = withTabs.find((x) => x.inPrimary);
      return c ? { ...c, forYou: c.tabs[0], following: c.tabs[1], how: 'positional' } : null;
    };
    return semantic ?? positional();
  };

  const homeTabMarks = ({ tablist, siblings, forYou, following }) => [
    [ATTR.tablist, tablist.ref],
    ...elKids(tablist)
      .filter((c) => contains(c, forYou) || contains(c, following))
      .map((c) => [ATTR.keep, c.ref]),
    ...siblings.filter((s) => find(s, matches(BUTTON))).map((s) => [ATTR.homeExtra, s.ref]),
  ];

  // ---- Feature: default to Following (a small state machine) -------------------------
  const IDLE_FOLLOW = freeze({ active: false, deadline: 0, lastClick: -Infinity });
  const startFollowing = (now, config) =>
    freeze({ active: config.defaultToFollowing, deadline: now + config.followingDeadlineMs, lastClick: -Infinity });

  /** (follow, now, tabs|null, config) → [follow', effects] */
  const stepFollowing = (f, now, tabs, config) =>
    !f.active
      ? [f, []]
      : now > f.deadline
        ? [{ ...f, active: false }, [fx.warn('following', 'Could not switch Home to Following before the deadline.')]]
        : !tabs
          ? [f, [fx.retry(250)]]
          : isSelected(tabs.following)
            ? [{ ...f, active: false }, [fx.log('debug', 'Following is selected')]]
            : now - f.lastClick < config.followingRetryMs
              ? [f, [fx.retry(config.followingRetryMs - (now - f.lastClick))]]
              : [{ ...f, lastClick: now }, [fx.click(tabs.following.ref), fx.retry(config.followingRetryMs)]];

  const homeFeature = (state, facts, config) => {
    if (facts.route !== 'home') return {};
    const tabs = findHomeTabs(facts.tablists);
    const [follow, followEffects] = stepFollowing(state.follow, facts.now, tabs, config);
    const missing =
      !tabs && facts.now - state.enteredHomeAt > config.warnAfterMs
        ? [fx.warn('tabs', 'Home timeline tabs not found; X markup may have changed.')]
        : [];
    return {
      state: { ...state, follow, homeTabs: tabs?.how ?? null },
      marks: tabs && config.minimalHomeTabs ? homeTabMarks(tabs) : [],
      effects: [...followEffects, ...missing],
    };
  };

  // ---- Feature: left nav + Settings link ----------------------------------------------
  /** The lowest node containing both Home and another primary link. */
  const navList = (nav) => {
    const home = find(nav, matchesAny(NAV.home));
    const other = find(nav, matchesAny(navSels(['explore', 'notifications'])));
    if (!home || !other) return nav;
    return [...pathTo(nav, home)].reverse().find((n) => contains(n, other)) ?? nav;
  };

  const anchorOf = (n) => (matches(ANCHOR)(n) ? n : find(n, matches(ANCHOR)));

  /** A non-active nav item to clone (active items are bold / filled). */
  const pickTemplate = (list, injected, currentPath) =>
    firstSome(['explore', 'history', 'notifications', 'home'], (kind) =>
      firstSome(findAll(list, matchesAny(NAV[kind])), (hit) => {
        const link = anchorOf(hit);
        if (!link || (injected && contains(injected, link))) return null;
        if (isActivePath(currentPath, pathname(link.attrs.href ?? ''))) return null;
        return { item: pathTo(list, link)[1] ?? link, link };
      })
    );

  const GEAR = freeze({
    tag: 'g',
    attrs: freeze({}),
    children: freeze([freeze({ tag: 'path', attrs: freeze({ d: SETTINGS_GEAR_PATH }), children: freeze([]) })]),
  });
  const STRIP = ['data-testid', 'id', 'aria-current', 'aria-selected', ...Object.values(ATTR)];

  /** Template item tree → native-looking Settings item tree. */
  const settingsTree = (item, hasText) =>
    pipe(
      mapElements(pipe(withoutAttrs(STRIP), (n) => ({ ...n, ref: null }))),
      withAttrs({ [ATTR.injected]: hasText }),
      updateFirst(
        matches(ANCHOR),
        pipe(
          withAttrs({ href: '/settings', 'aria-label': 'Settings', title: 'Settings', [ATTR.settings]: '' }),
          updateFirst(matches(SVG), (svg) => ({
            ...withAttrs({ viewBox: '0 0 24 24', 'aria-hidden': 'true', fill: 'currentColor' })(svg),
            children: [GEAR],
          })),
          updateFirst((n) => isText(n) && n.text.trim() !== '', () => ({ text: 'Settings' }))
        )
      )
    )(item);

  const settingsEffects = (nav, list, currentPath, config, off) => {
    const injected = find(nav, matches(INJECTED));
    const removeInjected = injected ? [fx.remove(injected.ref)] : [];
    const native = find(list, (n) => matchesAny(NATIVE_SETTINGS)(n) && !(ATTR.settings in n.attrs));
    const wanted = !off && !native && config.injectSettings && config.leftNavKeep.includes('settings');
    if (!wanted) return removeInjected;

    const tpl = pickTemplate(list, injected, currentPath);
    if (!tpl) return [];
    // Re-clone when X switches between icon-only and labelled nav (window width).
    const hasText = label(tpl.link) ? '1' : '0';
    if (injected?.attrs[ATTR.injected] === hasText) return [];
    return [...removeInjected, fx.insert(list.ref, settingsTree(tpl.item, hasText), '/settings')];
  };

  const navFeature = (state, facts, config) => {
    if (!config.minimalLeftNav) return {};
    if (!facts.nav) {
      return facts.now - state.bootAt > config.warnAfterMs
        ? { effects: [fx.warn('nav', 'Primary nav not found; X markup may have changed.')] }
        : {};
    }
    const list = navList(facts.nav);
    return {
      marks: [[ATTR.navlist, list.ref]],
      effects: settingsEffects(facts.nav, list, facts.path, config, false),
    };
  };

  // ---- Feature: right sidebar ---------------------------------------------------------
  const isNews = matches(NEWS);
  const isSectionish = matchesAny(SECTIONISH);
  const isProtected = memo((n) =>
    descendants(n).some(
      anyOf(matchesAny(PROTECTED), (d) => matchesAny(HEADINGS.slice(0, 3))(d) && TODAYS_NEWS.has(label(d)))
    )
  );

  /** chain = [sidebar, …, target]. Climb to the outermost wrapper that is only this card. */
  const cardSlot = (chain) => {
    const climb = (i, ok) => (i - 1 > 0 && ok(chain[i - 1]) ? climb(i - 1, ok) : i);
    const semantic = chain.findLastIndex((n, i) => i > 0 && isSectionish(n));
    const idx =
      semantic > 0
        ? climb(semantic, (parent) => elKids(parent).length === 1)
        : climb(
            chain.length - 1,
            (parent) => !isProtected(parent) && descendants(parent).filter(isSectionish).length <= 1
          );
    return idx > 0 && !isProtected(chain[idx]) ? chain[idx] : null;
  };

  const sidebarSlots = (sidebar) => {
    const isTarget = ([n, ancestors]) =>
      (matchesAny(SIDEBAR_TARGETS)(n) && !isNews(n) && !ancestors.some(isNews)) ||
      (matchesAny(HEADINGS)(n) && SIDEBAR_HEADINGS.has(label(n)));
    return [
      ...new Set(
        walk(sidebar)
          .filter(isTarget)
          .map(([n, ancestors]) => cardSlot([...ancestors, n]))
          .filter(Boolean)
      ),
    ];
  };

  const sidebarFeature = (state, facts, config) =>
    config.cleanRightSidebar && facts.sidebar
      ? { marks: sidebarSlots(facts.sidebar).map((n) => [ATTR.hide, n.ref]) }
      : {};

  // ---- Reconciliation -------------------------------------------------------------------
  /** desired: [attr, ref][]   current: { [attr]: ref[] }   → minimal attr effects */
  const reconcile = (desired, current) =>
    MANAGED.flatMap((name) => {
      const want = new Set(desired.filter(([a]) => a === name).map(([, ref]) => ref));
      const have = new Set(current[name] ?? []);
      return [
        ...[...have].filter((ref) => !want.has(ref)).map((ref) => fx.attr(ref, name, null)),
        ...[...want].filter((ref) => !have.has(ref)).map((ref) => fx.attr(ref, name, '')),
      ];
    });

  // ---- update: (State, Event) → { State, Effect[] } ---------------------------------------
  const FEATURES = freeze([homeFeature, navFeature, sidebarFeature]);

  const initialState = (now, off) =>
    freeze({
      off,
      route: null,
      bootAt: now,
      enteredHomeAt: 0,
      follow: IDLE_FOLLOW,
      homeTabs: null,
      warned: freeze([]),
    });

  /** Fold one feature into the accumulator; a throwing feature contributes only a warning. */
  const runFeature = (facts, config) => (acc, feature) => {
    try {
      const out = feature(acc.state, facts, config);
      return {
        state: out.state ?? acc.state,
        marks: [...acc.marks, ...(out.marks ?? [])],
        effects: [...acc.effects, ...(out.effects ?? [])],
      };
    } catch (err) {
      const msg = `${feature.name} failed (others keep running): ${err?.stack ?? err}`;
      return { ...acc, effects: [...acc.effects, fx.warn(`err:${feature.name}`, msg)] };
    }
  };

  /** Turn first-time warnings into logs and remember them; drop repeats. */
  const settleWarnings = (state, effects) =>
    effects.reduce(
      (acc, e) =>
        e.type !== 'warn'
          ? { ...acc, effects: [...acc.effects, e] }
          : acc.state.warned.includes(e.key)
            ? acc
            : {
                state: { ...acc.state, warned: [...acc.state.warned, e.key] },
                effects: [...acc.effects, fx.log('warn', e.msg)],
              },
      { state, effects: [] }
    );

  const frame = (config, prev, facts) => {
    const entered = facts.route === 'home' && prev.route !== 'home';
    const state = {
      ...prev,
      route: facts.route,
      ...(entered ? { enteredHomeAt: facts.now, follow: startFollowing(facts.now, config) } : {}),
    };
    const start = { state, marks: [], effects: [] };
    const acc = state.off
      ? { ...start, effects: facts.nav ? settingsEffects(facts.nav, facts.nav, facts.path, config, true) : [] }
      : FEATURES.reduce(runFeature(facts, config), start);
    // No marks wanted while off, so reconcile strips every mark: a clean page.
    return settleWarnings(acc.state, [...reconcile(acc.marks, facts.marked), ...acc.effects]);
  };

  const update = (config) => (state, event) => {
    switch (event.type) {
      case 'frame':
        return frame(config, state, event.facts);
      case 'userTab': // a real interaction with the Home tabs: leave the user's choice alone
        return state.follow.active && state.route === 'home'
          ? {
              state: { ...state, follow: { ...state.follow, active: false } },
              effects: [fx.log('debug', 'manual tab choice; standing down')],
            }
          : { state, effects: [] };
      case 'toggle': {
        const off = !state.off;
        return {
          state: { ...state, off, follow: { ...state.follow, active: false } },
          effects: [
            fx.rootAttr(ATTR.off, off ? '' : null),
            fx.persist(STORAGE_KEY, off ? '1' : '0'),
            fx.log('info', off ? 'disabled' : 'enabled'),
            fx.retry(0),
          ],
        };
      }
      default:
        return { state, effects: [] };
    }
  };

  const core = freeze({
    DEFAULT_CONFIG,
    ATTR,
    MANAGED,
    STORAGE_KEY,
    sel,
    attr,
    has,
    eq,
    starts,
    includes,
    toCss,
    matches,
    label,
    routeOf,
    navRootsCss,
    buildCss,
    findHomeTabs,
    homeTabMarks,
    stepFollowing,
    navList,
    pickTemplate,
    settingsTree,
    settingsEffects,
    sidebarSlots,
    reconcile,
    initialState,
    update,
  });

  // ===========================================================================
  // BROWSER: reads the page, applies changes, runs timers and listeners.
  // ===========================================================================

  const boot = (config) => {
    const root = document.documentElement;

    // ---- observe: DOM → Facts ---------------------------------------------------
    const snapshot = (el, depth = Infinity) =>
      freeze({
        ref: el,
        tag: el.localName,
        attrs: freeze(Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value]))),
        children: freeze(
          el.localName === 'svg' || depth <= 0
            ? []
            : Array.from(el.childNodes).flatMap((n) =>
                n.nodeType === 1 ? [snapshot(n, depth - 1)] : n.nodeType === 3 ? [freeze({ text: n.nodeValue })] : []
              )
        ),
      });

    const TABLIST_EXCLUDE = 'header[role="banner"], [data-testid="sidebarColumn"], #layers, [role="dialog"], aside';
    const readTablists = () =>
      Array.from(document.querySelectorAll('[role="tablist"]'))
        .filter((tl) => !tl.closest(TABLIST_EXCLUDE))
        .map((tl) => {
          const row = tl.parentElement;
          const siblings = row && row.childElementCount <= 4 ? Array.from(row.children).filter((s) => s !== tl) : [];
          return freeze({
            tablist: snapshot(tl),
            siblings: freeze(siblings.map((s) => snapshot(s, 6))), // bounded: a sibling could be huge
            inPrimary: !!tl.closest('[data-testid="primaryColumn"], main'),
          });
        });

    const NAV_ROOTS = navRootsCss().join(', ');
    const HOME_CSS = cssList(NAV.home);
    const readNav = () => {
      const nav = document.querySelector(NAV_ROOTS);
      return nav ? snapshot(nav) : null;
    };

    const readSidebar = () => {
      const legacy = document.querySelector('[data-testid="sidebarColumn"]');
      const aside =
        legacy ??
        Array.from(document.querySelectorAll('aside')).find(
          (a) =>
            !a.closest('main, [role="main"], header, [role="dialog"]') &&
            !a.querySelector(HOME_CSS) &&
            a.querySelector('form[role="search"], input[type="search"], a[href^="/i/premium"], section, [data-who-to-follow]')
        );
      return aside ? snapshot(aside) : null;
    };

    const observe = () => {
      const path = location.pathname;
      const route = routeOf(path);
      return freeze({
        now: Date.now(),
        path,
        route,
        tablists: freeze(route === 'home' ? readTablists() : []),
        nav: config.minimalLeftNav ? readNav() : null,
        sidebar: config.cleanRightSidebar ? readSidebar() : null,
        marked: freeze(Object.fromEntries(MANAGED.map((a) => [a, Array.from(document.querySelectorAll(`[${a}]`))]))),
      });
    };

    // ---- perform: Effect → DOM ----------------------------------------------------
    const SVG_NS = 'http://www.w3.org/2000/svg';
    const render = (node, inSvg = false) => {
      if (isText(node)) return document.createTextNode(node.text);
      const svg = inSvg || node.tag === 'svg';
      const el = svg ? document.createElementNS(SVG_NS, node.tag) : document.createElement(node.tag);
      Object.entries(node.attrs)
        .filter(([k]) => k !== 'xmlns')
        .forEach(([k, v]) => el.setAttribute(k, v));
      node.children.forEach((c) => el.appendChild(render(c, svg)));
      return el;
    };

    // Rendered nodes have no React handlers, so a plain click would full-reload the
    // app. Route through X's router instead; fall back to a reload if it didn't react.
    const spaNavigate = (event) => {
      if (event.defaultPrevented || event.button !== 0) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; // new tab etc.
      event.preventDefault();
      const href = event.currentTarget.getAttribute('href');
      if (location.pathname === href) return;
      const titleBefore = document.title;
      history.pushState(null, '', href);
      window.dispatchEvent(new PopStateEvent('popstate', { state: null }));
      setTimeout(() => {
        if (location.pathname === href && document.title === titleBefore) location.reload();
      }, 1500);
    };

    // Tabs can be <a href="/home">. If React's handler isn't attached yet, a synthetic
    // click would do a full navigation (reload → click → reload…). A window bubble
    // listener runs after React's root listener, so cancelling there is always safe.
    const clickWithoutNativeNav = (el) => {
      const cancel = (e) => e.preventDefault();
      window.addEventListener('click', cancel);
      try {
        el.click();
      } finally {
        window.removeEventListener('click', cancel);
      }
    };

    const setAttr = (el, name, value) => (value === null ? el.removeAttribute(name) : el.setAttribute(name, value));

    const performers = {
      attr: (e) => setAttr(e.el, e.name, e.value),
      rootAttr: (e) => setAttr(root, e.name, e.value),
      click: (e) => clickWithoutNativeNav(e.el),
      retry: (e) => schedule(e.ms),
      insert: (e) => {
        const node = render(e.tree);
        const link = node.matches(`[${ATTR.settings}]`) ? node : node.querySelector(`[${ATTR.settings}]`);
        if (e.navigate) link?.addEventListener('click', spaNavigate);
        e.parent.appendChild(node);
      },
      remove: (e) => e.el.remove(),
      persist: (e) => {
        try {
          localStorage.setItem(e.key, e.value);
        } catch {}
      },
      log: (e) => {
        if (e.level !== 'debug' || config.debug) console[e.level === 'debug' ? 'debug' : e.level](`[clean-x] ${e.msg}`);
      },
    };
    const perform = (e) => {
      try {
        performers[e.type](e);
      } catch (err) {
        console.warn('[clean-x] effect failed', e.type, err);
      }
    };

    // ---- the single mutable cell + event loop ---------------------------------------
    const readOff = () => {
      try {
        return localStorage.getItem(STORAGE_KEY) === '1';
      } catch {
        return false;
      }
    };
    const step = update(config);
    let state = initialState(Date.now(), readOff());
    const dispatch = (event) => {
      const out = step(state, event);
      state = freeze(out.state);
      out.effects.forEach(perform);
    };

    let styleEl = null;
    const ensureStyle = () => {
      if (styleEl?.isConnected) return;
      styleEl = document.createElement('style');
      styleEl.id = 'xclean-style';
      styleEl.textContent = buildCss(config);
      (document.head ?? root).appendChild(styleEl);
    };

    // Scheduler: runs immediately (as a microtask, i.e. before paint) when idle,
    // otherwise at most once per MIN_GAP. A shorter request pulls a pending run forward.
    const MIN_GAP = 100;
    let timer = 0;
    let dueAt = Infinity;
    let lastRun = -Infinity;
    const run = () => {
      timer = 0;
      dueAt = Infinity;
      lastRun = performance.now();
      ensureStyle();
      dispatch({ type: 'frame', facts: observe() });
    };
    function schedule(ms = 0) {
      const now = performance.now();
      const at = Math.max(now + ms, lastRun + MIN_GAP);
      if (at >= dueAt) return;
      clearTimeout(timer);
      dueAt = at;
      if (at <= now) {
        timer = -1;
        queueMicrotask(() => timer === -1 && run());
      } else {
        timer = setTimeout(run, at - now);
      }
    }

    // ---- wiring ---------------------------------------------------------------------
    if (state.off) setAttr(root, ATTR.off, '');
    ensureStyle(); // before first paint
    new MutationObserver(() => schedule()).observe(root, { childList: true, subtree: true });
    window.addEventListener('popstate', () => schedule());
    window.navigation?.addEventListener('navigatesuccess', () => schedule());

    const onTabInteraction = (e) => {
      if (!e.isTrusted) return;
      if (e.type === 'keydown' && !['Enter', ' ', 'ArrowLeft', 'ArrowRight'].includes(e.key)) return;
      const tab = e.target?.closest?.('[role="tab"]');
      if (tab && !tab.closest(TABLIST_EXCLUDE)) dispatch({ type: 'userTab' });
    };
    document.addEventListener('pointerdown', onTabInteraction, true);
    document.addEventListener('keydown', onTabInteraction, true);
    document.addEventListener(
      'keydown',
      (e) => {
        const h = config.hotkey;
        if (!h || !e.isTrusted || e.code !== h.code) return;
        if (e.altKey !== !!h.altKey || e.shiftKey !== !!h.shiftKey || e.metaKey || e.ctrlKey) return;
        e.preventDefault();
        dispatch({ type: 'toggle' });
      },
      true
    );

    // Console handle: cleanX.toggle(), cleanX.state(), cleanX.core
    window.cleanX = freeze({ toggle: () => dispatch({ type: 'toggle' }), state: () => state, config, core });

    schedule();
  };

  // Userscript managers run this with `window`; Node (unit tests) gets the exports.
  if (typeof window === 'undefined') module.exports = core;
  else boot(DEFAULT_CONFIG);
})();
