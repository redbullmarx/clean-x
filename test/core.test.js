'use strict';
// Unit tests for the pure core of clean-x.user.js. Run: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const core = require('../clean-x.user.js');

const { ATTR, DEFAULT_CONFIG: CFG } = core;
const step = core.update(CFG);

// ---- helpers ------------------------------------------------------------------
/** Deep-freeze inputs: any mutation inside the (strict-mode) core would throw. */
const deepFreeze = (o, seen = new WeakSet()) => {
  if (o && typeof o === 'object' && !seen.has(o)) {
    seen.add(o);
    Object.values(o).forEach((v) => deepFreeze(v, seen));
    Object.freeze(o);
  }
  return o;
};
/** Snapshot-shaped element; `ref` is an opaque handle, as in the real shell. */
const h = (tag, attrs = {}, ...children) => ({
  ref: { el: tag, attrs },
  tag,
  attrs,
  children: children.map((c) => (typeof c === 'string' ? { text: c } : c)),
});
const facts = (over = {}) => {
  const path = over.path ?? '/home';
  return deepFreeze({ now: 1_000, path, route: core.routeOf(path), tablists: [], nav: null, sidebar: null, marked: {}, ...over });
};
const ofType = (effects, type) => effects.filter((e) => e.type === type);
const marksOf = (effects) =>
  ofType(effects, 'attr')
    .filter((e) => e.value !== null)
    .map((e) => [e.name, e.el]);

const homeTabs = ({ selected = 'for-you', pinnedAttrs = true, labels = ['For you', 'Following'], primary = true } = {}) => {
  const tab = (name, pin) =>
    h(
      'div',
      { role: 'presentation' },
      h(
        'a',
        {
          role: 'tab',
          href: '/home',
          'aria-selected': String(selected === pin),
          ...(pinnedAttrs && pin ? { 'data-pinned-timeline': pin } : {}),
        },
        h('span', {}, name),
        h('span', { 'aria-hidden': 'true' }, name) // X's invisible sizer duplicate
      )
    );
  const tablist = h('div', { role: 'tablist' }, tab(labels[0], 'for-you'), tab(labels[1], 'following'), tab('Politics', null));
  const plus = h('div', {}, h('div', {}, h('button', { 'aria-label': 'Manage timelines' }, '+')));
  return { tablist, siblings: [plus], inPrimary: primary };
};
const tabEl = (cand, i) => cand.tablist.children[i]; // presentation wrapper
const tabLink = (cand, i) => cand.tablist.children[i].children[0];

const navItem = (href, name, labelled, extra = {}) =>
  h('a', { href, class: 'r-nav', ...extra }, h('svg', { viewBox: '0 0 24 24' }), ...(labelled ? [h('span', {}, name)] : []));
const navTree = ({ labelled = true, native = false, injected = null } = {}) =>
  h(
    'nav',
    { 'aria-label': 'Primary', role: 'navigation' },
    navItem('/home', 'Home', labelled, { 'data-testid': 'AppTabBar_Home_Link' }),
    navItem('/explore', 'Explore', labelled, { 'data-testid': 'AppTabBar_Explore_Link' }),
    navItem('/notifications', 'Notifications', labelled),
    navItem('/messages', 'Messages', labelled),
    navItem('/i/history', 'History', labelled),
    ...(native ? [navItem('/settings', 'Settings', labelled)] : []),
    ...(injected ? [injected] : [])
  );
const injectedItem = (hasText) =>
  h('a', { href: '/settings', [ATTR.settings]: '', [ATTR.injected]: hasText }, h('svg'), ...(hasText === '1' ? [h('span', {}, 'Settings')] : []));

const sidebarTree = () => {
  const card = (id, ...c) => h('div', { id }, ...c);
  return h(
    'div',
    { 'data-testid': 'sidebarColumn' },
    h(
      'div',
      {},
      card('search', h('form', { role: 'search' }, h('input', { type: 'search' }))),
      card('prem', h('aside', { 'aria-label': 'Subscribe to Premium' }, h('h2', {}, 'Subscribe to Premium'))),
      card('news', h('div', { 'data-testid': 'news_sidebar' }, h('h2', {}, "Today's News"), h('a', { href: '/x?src=trend_click' }, 'story'))),
      card('trend', h('section', {}, h('h2', {}, "What's happening"), h('div', { 'aria-label': 'Timeline: Trending now' }, h('div', { 'data-testid': 'trend' }, '#a')))),
      card('wtf', h('aside', { 'aria-label': 'Who to follow' }, h('h2', {}, 'Who to follow'))),
      card('plain', h('div', {}, h('div', {}, h('h2', {}, 'What’s happening'), h('span', {}, 'no semantics')))),
      h('nav', { 'aria-label': 'Footer' }, h('a', { href: '/tos' }, 'Terms'))
    )
  );
};
const ids = (nodes) => nodes.map((n) => n.attrs.id ?? n.tag).sort();

// ---- selector DSL & tree helpers ------------------------------------------------------
test('selector DSL: one definition yields matching CSS text and tree predicate', () => {
  const s = core.sel('aside', core.includes('aria-label', 'Who to follow', true));
  assert.equal(core.toCss(s), 'aside[aria-label*="Who to follow" i]');
  assert.ok(core.matches(s)(h('aside', { 'aria-label': 'WHO TO FOLLOW list' })));
  assert.ok(!core.matches(s)(h('div', { 'aria-label': 'Who to follow' })));
  assert.equal(core.toCss(core.attr(core.has('data-x'), core.starts('href', '/i/'))), '[data-x][href^="/i/"]');
});

test('label() ignores aria-hidden duplicates and normalises whitespace', () => {
  assert.equal(core.label(h('a', {}, h('span', {}, '  Following\n'), h('span', { 'aria-hidden': 'true' }, 'Following'))), 'following');
});

// ---- Home tabs --------------------------------------------------------------------------
test('findHomeTabs: pinned attributes, then English labels, then position', () => {
  const pinnedCand = homeTabs();
  const a = core.findHomeTabs([pinnedCand]);
  assert.equal(a.how, 'semantic');
  assert.equal(a.following, tabLink(pinnedCand, 1));

  const labelCand = homeTabs({ pinnedAttrs: false });
  assert.equal(core.findHomeTabs([labelCand]).following, tabLink(labelCand, 1));

  const foreign = homeTabs({ pinnedAttrs: false, labels: ['Para ti', 'Siguiendo'] });
  const c = core.findHomeTabs([foreign]);
  assert.equal(c.how, 'positional');
  assert.equal(c.following, tabLink(foreign, 1));

  assert.equal(core.findHomeTabs([homeTabs({ pinnedAttrs: false, labels: ['x', 'y'], primary: false })]), null);
  assert.equal(core.findHomeTabs([]), null);
});

test('homeTabMarks: keep For you + Following, mark tablist and the "+" button', () => {
  const cand = homeTabs();
  const marks = core.homeTabMarks(core.findHomeTabs([cand]));
  assert.deepEqual(marks, [
    [ATTR.tablist, cand.tablist.ref],
    [ATTR.keep, tabEl(cand, 0).ref],
    [ATTR.keep, tabEl(cand, 1).ref],
    [ATTR.homeExtra, cand.siblings[0].ref],
  ]);
});

// ---- Following state machine -------------------------------------------------------------
test('stepFollowing: every branch', () => {
  const tabs = core.findHomeTabs([homeTabs()]);
  const selected = core.findHomeTabs([homeTabs({ selected: 'following' })]);
  const f = { active: true, deadline: 10_000, lastClick: -Infinity };

  assert.deepEqual(core.stepFollowing({ ...f, active: false }, 0, tabs, CFG), [{ ...f, active: false }, []]);

  const [late, lateFx] = core.stepFollowing(f, 10_001, tabs, CFG);
  assert.equal(late.active, false);
  assert.equal(lateFx[0].type, 'warn');

  assert.deepEqual(core.stepFollowing(f, 0, null, CFG)[1], [{ type: 'retry', ms: 250 }]);

  assert.equal(core.stepFollowing(f, 0, selected, CFG)[0].active, false);

  const [clicked, clickFx] = core.stepFollowing(f, 500, tabs, CFG);
  assert.equal(clicked.lastClick, 500);
  assert.deepEqual(clickFx.map((e) => e.type), ['click', 'retry']);
  assert.equal(clickFx[0].el, tabs.following.ref);

  const [, waitFx] = core.stepFollowing(clicked, 700, tabs, CFG);
  assert.deepEqual(waitFx, [{ type: 'retry', ms: 400 }]); // rate-limited
});

test('update: entering Home clicks Following once, then respects a manual choice', () => {
  const cand = homeTabs();
  const s0 = deepFreeze(core.initialState(0, false));

  const r1 = step(s0, { type: 'frame', facts: facts({ tablists: [cand] }) });
  assert.equal(ofType(r1.effects, 'click')[0].el, tabLink(cand, 1).ref);
  assert.equal(r1.state.follow.active, true);
  assert.ok(marksOf(r1.effects).some(([a, el]) => a === ATTR.keep && el === tabEl(cand, 1).ref));

  const r2 = step(deepFreeze(r1.state), { type: 'userTab' });
  assert.equal(r2.state.follow.active, false);

  const r3 = step(deepFreeze(r2.state), { type: 'frame', facts: facts({ now: 2_000, tablists: [cand] }) });
  assert.equal(ofType(r3.effects, 'click').length, 0);

  // Leaving and re-entering Home re-arms the default
  const away = step(deepFreeze(r3.state), { type: 'frame', facts: facts({ now: 3_000, path: '/explore' }) });
  const back = step(deepFreeze(away.state), { type: 'frame', facts: facts({ now: 4_000, tablists: [cand] }) });
  assert.equal(ofType(back.effects, 'click').length, 1);
});

test('update: a warning is logged once, however many frames trigger it', () => {
  let state = deepFreeze(core.initialState(0, false));
  const logs = [];
  for (const now of [100, 20_000, 30_000, 40_000]) {
    const r = step(state, { type: 'frame', facts: facts({ now }) }); // on Home, no tabs, no nav
    state = deepFreeze(r.state);
    logs.push(...ofType(r.effects, 'log').filter((e) => e.level === 'warn'));
  }
  assert.deepEqual(logs.map((e) => e.msg).sort(), [
    'Could not switch Home to Following before the deadline.',
    'Home timeline tabs not found; X markup may have changed.',
    'Primary nav not found; X markup may have changed.',
  ]);
});

// ---- Reconciliation ------------------------------------------------------------------------
test('reconcile: adds missing marks, removes stale ones, leaves the rest alone', () => {
  const [a, b, c] = [{}, {}, {}];
  const out = core.reconcile([[ATTR.hide, a], [ATTR.hide, b]], { [ATTR.hide]: [b, c] });
  assert.deepEqual(out, [
    { type: 'attr', el: c, name: ATTR.hide, value: null },
    { type: 'attr', el: a, name: ATTR.hide, value: '' },
  ]);
  assert.deepEqual(core.reconcile([], {}), []);
});

// ---- Left nav & Settings ------------------------------------------------------------------
test('nav: marks the item list and inserts a native-looking Settings clone', () => {
  const nav = navTree();
  const r = step(core.initialState(0, false), { type: 'frame', facts: facts({ path: '/home', nav }) });
  assert.ok(marksOf(r.effects).some(([a, el]) => a === ATTR.navlist && el === nav.ref));

  const [ins] = ofType(r.effects, 'insert');
  assert.equal(ins.parent, nav.ref);
  assert.equal(ins.navigate, '/settings');
  const t = ins.tree;
  assert.equal(t.tag, 'a');
  assert.equal(t.ref, null);
  assert.equal(t.attrs.href, '/settings');
  assert.equal(t.attrs.class, 'r-nav'); // keeps X's styling classes
  assert.equal(t.attrs['data-testid'], undefined); // cloned from Explore, test id stripped
  assert.equal(t.attrs[ATTR.injected], '1');
  assert.equal(t.attrs[ATTR.settings], '');
  assert.equal(t.children[0].children[0].tag, 'g');
  assert.match(t.children[0].children[0].children[0].attrs.d, /^M10\.54/);
  assert.equal(core.label(t), 'settings');
});

test('nav: template skips the active page', () => {
  const nav = navTree();
  const tpl = core.pickTemplate(nav, null, '/explore');
  assert.equal(tpl.link.attrs.href, '/i/history');
});

test('nav: injected Settings is stable, re-cloned on layout change, removed if native exists', () => {
  const stable = navTree({ injected: injectedItem('1') });
  assert.deepEqual(core.settingsEffects(stable, stable, '/home', CFG, false), []);

  const iconOnly = navTree({ labelled: false, injected: injectedItem('1') });
  const re = core.settingsEffects(iconOnly, iconOnly, '/home', CFG, false);
  assert.deepEqual(re.map((e) => e.type), ['remove', 'insert']);
  assert.equal(re[1].tree.attrs[ATTR.injected], '0');

  const inj = injectedItem('1');
  const native = navTree({ native: true, injected: inj });
  assert.deepEqual(core.settingsEffects(native, native, '/home', CFG, false), [{ type: 'remove', el: inj.ref }]);
});

// ---- Right sidebar --------------------------------------------------------------------------
test('sidebar: collapses Premium, trends and Who to follow; protects search, news, footer', () => {
  assert.deepEqual(ids(core.sidebarSlots(sidebarTree())), ['plain', 'prem', 'trend', 'wtf']);
});

test('sidebar: never climbs to (or hides) the sidebar root itself', () => {
  const only = h('div', { 'data-testid': 'sidebarColumn' }, h('div', { id: 'only' }, h('aside', { 'aria-label': 'Who to follow' })));
  assert.deepEqual(ids(core.sidebarSlots(only)), ['only']);
});

// ---- Toggle, isolation, purity ----------------------------------------------------------------
test('toggle off: strips every mark and the injected link, persists the choice', () => {
  const inj = injectedItem('1');
  const nav = navTree({ injected: inj });
  const hidden = {};
  const t = step(core.initialState(0, false), { type: 'toggle' });
  assert.deepEqual(
    t.effects.map((e) => e.type),
    ['rootAttr', 'persist', 'log', 'retry']
  );
  const r = step(deepFreeze(t.state), {
    type: 'frame',
    facts: facts({ nav, tablists: [homeTabs()], marked: { [ATTR.hide]: [hidden], [ATTR.navlist]: [nav.ref] } }),
  });
  assert.deepEqual(
    r.effects.map((e) => [e.type, e.el, e.value]),
    [
      ['attr', hidden, null],
      ['attr', nav.ref, null],
      ['remove', inj.ref, undefined],
    ]
  );
});

test('a throwing feature is isolated: others still run, error is warned once', () => {
  const broken = { tag: 'div', attrs: null, children: [] }; // attrs: null makes matching throw
  const nav = navTree({ injected: injectedItem('1') });
  const f = facts({ path: '/explore', nav, sidebar: broken });
  const r1 = step(core.initialState(0, false), { type: 'frame', facts: f });
  assert.ok(marksOf(r1.effects).some(([a]) => a === ATTR.navlist));
  assert.equal(ofType(r1.effects, 'log').filter((e) => /sidebarFeature failed/.test(e.msg)).length, 1);
  const r2 = step(deepFreeze(r1.state), { type: 'frame', facts: f });
  assert.equal(ofType(r2.effects, 'log').length, 0);
});

test('update is deterministic: same state and event, same result', () => {
  const s = deepFreeze(core.initialState(0, false));
  const e = deepFreeze({ type: 'frame', facts: facts({ nav: navTree(), sidebar: sidebarTree(), tablists: [homeTabs()] }) });
  assert.deepEqual(step(s, e), step(s, e));
});

test('buildCss: pure, one rule per line, follows config', () => {
  const css = core.buildCss(CFG);
  assert.equal(css, core.buildCss(CFG));
  assert.ok(css.split('\n').every((line) => /\{[^}]*\}$/.test(line)));
  assert.ok(css.includes(`[${ATTR.navlist}] > :not(`));
  assert.ok(!core.buildCss({ ...CFG, minimalLeftNav: false }).includes(ATTR.navlist));
});
