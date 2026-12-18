import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { JSDOM } from 'jsdom';

const nativeUiSource = readFileSync(new URL('../lib/native-ui.js', import.meta.url), 'utf8');

function setupNativeUiDom(t, { initialSettings = {}, nativeMenuItems } = {}) {
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    runScripts: 'outside-only',
    url: 'https://127.0.0.1:41999/c/conv-1'
  });
  const win = dom.window;
  const doc = win.document;

  // Make JSDOM elements report non-zero layout rects unless hidden.
  Object.defineProperty(win.HTMLElement.prototype, 'getBoundingClientRect', {
    configurable: true,
    value() {
      if (this.hidden || this.style?.display === 'none') {
        return { x: 0, y: 0, width: 0, height: 0, top: 0, left: 0, right: 0, bottom: 0 };
      }
      return { x: 10, y: 10, width: 180, height: 32, top: 10, left: 10, right: 190, bottom: 42 };
    }
  });

  let settings = { enabled: true, responseBranch: true, language: 'zh-CN', autoCheckUpdates: false, ...initialSettings };
  let env = null;
  const deletedIds = [];

  const mountedEffects = new Map();
  let renderSlot = null;
  let stateMap = new Map();
  let refMap = new Map();
  let stateCursor = 0;
  let refCursor = 0;
  let pendingEffects = [];

  const flushTree = (slot, tree, container) => {
    const prevCleanups = mountedEffects.get(slot) || [];
    for (const fn of prevCleanups) { try { fn?.(); } catch {} }
    mountedEffects.set(slot, []);
    renderSlot = slot;
    stateCursor = 0;
    refCursor = 0;
    pendingEffects = [];

    const toDom = node => {
      if (node == null || node === false || node === true) return doc.createDocumentFragment();
      if (typeof node === 'string' || typeof node === 'number') return doc.createTextNode(String(node));
      if (Array.isArray(node)) {
        const frag = doc.createDocumentFragment();
        for (const child of node) frag.appendChild(toDom(child));
        return frag;
      }
      if (typeof node.type === 'function') {
        const mergedProps = { ...(node.props || {}), children: node.children };
        if (typeof node.type.prototype?.render === 'function') {
          return toDom(new node.type(mergedProps).render());
        }
        return toDom(node.type(mergedProps));
      }
      if (node.type === win.React.Fragment) {
        return toDom(node.children);
      }
      const el = doc.createElement(String(node.type || 'div'));
      const props = node.props || {};
      for (const [k, v] of Object.entries(props)) {
        if (k === 'children' || k === 'key' || k === 'style' || v == null || v === false) continue;
        if (k === 'ref' && typeof v === 'object') { v.current = el; continue; }
        if (k === 'className') { el.className = String(v); continue; }
        if (k === 'disabled') { el.disabled = Boolean(v); continue; }
        if (k === 'autoFocus') continue;
        if (k.startsWith('on') && typeof v === 'function') {
          el.addEventListener(k.slice(2).toLowerCase(), v);
          continue;
        }
        el.setAttribute(k, v === true ? '' : String(v));
      }
      el.appendChild(toDom(node.children));
      return el;
    };

    container.replaceChildren(toDom(tree));
    const cleanups = [];
    for (const eff of pendingEffects) {
      const ret = eff();
      if (typeof ret === 'function') cleanups.push(ret);
    }
    mountedEffects.set(slot, cleanups);
    renderSlot = null;
  };

  win.React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    Fragment: Symbol('Fragment'),
    Component: class Component {
      constructor(props) { this.props = props; this.state = {}; }
      render() { return this.props.children; }
    },
    useState(init) {
      const key = `${renderSlot}:s:${stateCursor++}`;
      if (!stateMap.has(key)) stateMap.set(key, typeof init === 'function' ? init() : init);
      return [stateMap.get(key), val => {
        const next = typeof val === 'function' ? val(stateMap.get(key)) : val;
        stateMap.set(key, next);
      }];
    },
    useRef(init) {
      const key = `${renderSlot}:r:${refCursor++}`;
      if (!refMap.has(key)) refMap.set(key, { current: init });
      return refMap.get(key);
    },
    useEffect(fn) { pendingEffects.push(fn); },
    useLayoutEffect(fn) { pendingEffects.push(fn); },
    useCallback: fn => fn,
    useMemo: fn => fn(),
    useSyncExternalStore: (_, getSnap) => getSnap()
  };

  let rootSeq = 0;
  win.ReactDOM = {
    createRoot(host) {
      const slot = `${host.dataset?.agyPowertoolsRoot || 'root'}-${++rootSeq}`;
      return {
        render(tree) {
          if (host.dataset?.agyPowertoolsRoot === 'conv-delete-modal' || host.dataset?.agyPowertoolsRoot === 'conv-menu') {
            flushTree(slot, tree, host);
          }
        },
        unmount() {
          const prevCleanups = mountedEffects.get(slot) || [];
          for (const fn of prevCleanups) { try { fn?.(); } catch {} }
          mountedEffects.delete(slot);
          host.replaceChildren();
        }
      };
    }
  };

  win.HC = ({ children }) => ({ type: win.React.Fragment, props: {}, children });
  win.IC = ({ children }) => ({ type: win.React.Fragment, props: {}, children });
  win.JC = ({ children, ...props }) => ({ type: 'div', props, children });
  win.KC = ({ children }) => ({ type: win.React.Fragment, props: {}, children });
  win.GC = ({ children, onClick, disabled, ...props }) => ({ type: 'button', props: { ...props, onClick, disabled, role: 'menuitem' }, children });
  win.dq = ({ name }) => ({ type: 'span', props: { className: 'google-symbols', 'aria-hidden': 'true' }, children: [name] });
  win.lHc = (id, opts) => (nativeMenuItems ? nativeMenuItems(id, opts) : [
    { id: 'rename', label: 'Rename', onClick: opts?.onRenameClick || (() => {}) },
    { id: 'split', label: 'Split', onClick: () => {} },
    { id: 'archive', label: 'Archive', accelerator: 'Ctrl+Alt+A', onClick: opts?.onArchiveClick || (() => {}) },
    { id: 'delete', label: 'Delete', destructive: true, onClick: opts?.onDeleteClick || (() => {}) }
  ]);

  win.__agyPanels = value => { env = value; return { Page: () => null, Sidebar: () => null, dispose() {} }; };
  win.__agyNativeAdapter = {
    wrap: tree => tree,
    installPage: () => true,
    conversationSummary: id => ({ id, title: `Title ${id}`, archived: false, pinned: false }),
    deleteConversation: async id => { deletedIds.push(id); return { ok: true }; }
  };
  win.__agyInitialSettings = settings;
  win.__agyPowertoolsHost = raw => {
    const { id, method, settings: patch } = JSON.parse(raw);
    if (method === 'settings.set') settings = { ...settings, ...patch };
    queueMicrotask(() => win.__agyPowertoolsReceive?.(id, method.startsWith('settings.') ? { ...settings } : { ok: true }));
  };

  win.eval(nativeUiSource);
  t.after(() => {
    try { win.__agyPowertools?.dispose?.(); } finally { win.close(); }
  });

  return { win, doc, getEnv: () => env, deletedIds };
}

function createNativeConvMenu(doc, { deleteTestId = 'agy-conv-item-delete', wrappedTrigger = true, includeExportItem = true, withSubmenu = false } = {}) {
  const popup = doc.createElement('div');
  popup.setAttribute('data-testid', 'context-menu-popup');
  popup.setAttribute('role', 'menu');

  if (includeExportItem) {
    const exportItem = doc.createElement('button');
    exportItem.setAttribute('data-testid', 'agy-export-markdown-menu-item');
    exportItem.setAttribute('role', 'menuitem');
    exportItem.textContent = '导出 Markdown';
    popup.appendChild(exportItem);
  }

  let deleteClicks = 0;
  let clickable;
  if (wrappedTrigger) {
    const wrapper = doc.createElement('div');
    if (deleteTestId) wrapper.setAttribute('data-testid', deleteTestId);
    wrapper.setAttribute('role', 'menuitem');
    const innerBtn = doc.createElement('button');
    innerBtn.setAttribute('data-testid', 'main-row-trigger');
    const icon = doc.createElement('span');
    icon.className = 'google-symbols';
    icon.setAttribute('aria-hidden', 'true');
    icon.textContent = 'delete';
    const label = doc.createElement('span');
    label.textContent = '删除';
    const acc = doc.createElement('span');
    acc.textContent = 'D';
    innerBtn.append(icon, label, acc);
    wrapper.appendChild(innerBtn);
    popup.appendChild(wrapper);
    clickable = innerBtn;
  } else {
    const btn = doc.createElement('button');
    if (deleteTestId) btn.setAttribute('data-testid', deleteTestId);
    btn.setAttribute('role', 'menuitem');
    btn.textContent = '删除';
    popup.appendChild(btn);
    clickable = btn;
  }
  clickable.addEventListener('click', () => { deleteClicks++; });
  doc.body.appendChild(popup);

  let submenu = null;
  if (withSubmenu) {
    submenu = doc.createElement('div');
    submenu.setAttribute('data-testid', 'context-menu-submenu-popup');
    submenu.setAttribute('role', 'menu');
    doc.body.appendChild(submenu);
  }

  return { popup, clickable, submenu, getDeleteClicks: () => deleteClicks };
}

function mountNativeDeleteDialog(doc, { confirmLabel = '删除', cancelLabel = '取消', confirmClass = 'bg-destructive' } = {}) {
  const dialog = doc.createElement('div');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  const title = doc.createElement('h2');
  title.textContent = '删除会话';
  const prose = doc.createElement('p');
  prose.textContent = '确定要删除此会话吗？此操作无法撤销。';
  const cancelBtn = doc.createElement('button');
  cancelBtn.textContent = cancelLabel;
  const confirmBtn = doc.createElement('button');
  confirmBtn.className = confirmClass;
  confirmBtn.textContent = confirmLabel;

  let confirmClicks = 0;
  let cancelClicks = 0;
  confirmBtn.addEventListener('click', () => { confirmClicks++; dialog.remove(); });
  cancelBtn.addEventListener('click', () => { cancelClicks++; dialog.remove(); });

  dialog.append(title, prose, cancelBtn, confirmBtn);
  doc.body.appendChild(dialog);
  // Simulate native dialog initially focusing Cancel.
  cancelBtn.focus();
  return {
    dialog,
    cancelBtn,
    confirmBtn,
    getConfirmClicks: () => confirmClicks,
    getCancelClicks: () => cancelClicks
  };
}

test('extendedMenu annotates delete item with D accelerator and preserves existing native testId without mutating source', async t => {
  const originalDelete = Object.freeze({ id: 'delete', label: 'Delete', destructive: true, onClick: () => {} });
  const { win } = setupNativeUiDom(t, {
    nativeMenuItems: () => [
      { id: 'rename', label: 'Rename', onClick: () => {} },
      originalDelete
    ]
  });

  const items = win.lHc('conv-1', {});
  const delItem = items.find(i => i.id === 'delete');
  assert.equal(delItem.accelerator, 'D');
  assert.equal(delItem.testId, 'agy-conv-item-delete');
  assert.equal(originalDelete.accelerator, undefined);
  assert.equal(originalDelete.testId, undefined);
});

test('extendedMenu preserves native delete testId and custom accelerator if already present', async t => {
  const { win } = setupNativeUiDom(t, {
    nativeMenuItems: () => [
      { id: 'delete', label: 'Delete', testId: 'native-conv-delete', accelerator: 'Del', destructive: true, onClick: () => {} }
    ]
  });

  const items = win.lHc('conv-1', {});
  const delItem = items.find(i => i.id === 'delete');
  assert.equal(delItem.testId, 'native-conv-delete');
  assert.equal(delItem.accelerator, 'Del');
});

test('pressing D in an open conversation menu triggers Delete, focuses confirm button, and Enter confirms once', async t => {
  const { win, doc } = setupNativeUiDom(t);
  win.lHc('conv-1', {});

  const { popup, clickable, getDeleteClicks } = createNativeConvMenu(doc, { wrappedTrigger: true });
  let dialogRefs = null;
  clickable.addEventListener('click', () => {
    popup.remove();
    dialogRefs = mountNativeDeleteDialog(doc);
  });

  const evD = new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true });
  popup.dispatchEvent(evD);
  assert.equal(evD.defaultPrevented, true);
  assert.equal(getDeleteClicks(), 1);
  assert.ok(dialogRefs, 'native delete dialog should open');

  await new Promise(r => setTimeout(r, 60));
  assert.equal(doc.activeElement, dialogRefs.confirmBtn);

  const evEnter = new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
  dialogRefs.confirmBtn.dispatchEvent(evEnter);
  assert.equal(evEnter.defaultPrevented, true);
  assert.equal(dialogRefs.getConfirmClicks(), 1);
  assert.equal(dialogRefs.getCancelClicks(), 0);
});

test('after pressing D, tabbing to Cancel lets Enter cancel instead of confirming delete', async t => {
  const { win, doc } = setupNativeUiDom(t);
  win.lHc('conv-1', {});

  const { popup, clickable } = createNativeConvMenu(doc, { wrappedTrigger: false });
  let dialogRefs = null;
  clickable.addEventListener('click', () => {
    popup.remove();
    dialogRefs = mountNativeDeleteDialog(doc);
  });

  popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'D', code: 'KeyD', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 60));
  assert.equal(doc.activeElement, dialogRefs.confirmBtn);

  dialogRefs.confirmBtn.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true }));
  dialogRefs.cancelBtn.focus();

  const evEnter = new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
  dialogRefs.cancelBtn.dispatchEvent(evEnter);
  assert.equal(evEnter.defaultPrevented, false);
  assert.equal(dialogRefs.getConfirmClicks(), 0);
});

test('after Escape closes the delete dialog, a subsequent unrelated dialog Enter is not hijacked', async t => {
  const { win, doc } = setupNativeUiDom(t);
  win.lHc('conv-1', {});

  const { popup, clickable } = createNativeConvMenu(doc, { wrappedTrigger: false });
  let dialogRefs = null;
  clickable.addEventListener('click', () => {
    popup.remove();
    dialogRefs = mountNativeDeleteDialog(doc);
  });

  popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 30));

  dialogRefs.confirmBtn.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  dialogRefs.dialog.remove();

  // Open a new unrelated confirmation dialog within 3 seconds (not via D shortcut).
  const other = mountNativeDeleteDialog(doc);
  const evEnter = new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true });
  other.cancelBtn.dispatchEvent(evEnter);
  assert.equal(evEnter.defaultPrevented, false);
  assert.equal(other.getConfirmClicks(), 0);
});

test('IME Process+KeyD triggers delete in an open conversation menu', async t => {
  const { win, doc } = setupNativeUiDom(t);
  win.lHc('conv-1', {});

  const { popup, getDeleteClicks } = createNativeConvMenu(doc, { deleteTestId: '' });
  const evIme = new win.KeyboardEvent('keydown', { key: 'Process', code: 'KeyD', isComposing: true, bubbles: true, cancelable: true });
  popup.dispatchEvent(evIme);
  assert.equal(evIme.defaultPrevented, true);
  assert.equal(getDeleteClicks(), 1);
});

test('safety guards: D does not fire with open submenu, non-conversation menu, editable focus, or disabled/disposed plugin', async t => {
  const { win, doc, getEnv } = setupNativeUiDom(t);
  win.lHc('conv-1', {});

  // 1. Submenu open
  const withSub = createNativeConvMenu(doc, { withSubmenu: true });
  withSub.popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  assert.equal(withSub.getDeleteClicks(), 0);
  withSub.popup.remove();
  withSub.submenu.remove();

  // 2. Non-conversation menu (no Powertools conversation menu items)
  const projMenu = createNativeConvMenu(doc, { includeExportItem: false });
  projMenu.popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  assert.equal(projMenu.getDeleteClicks(), 0);
  projMenu.popup.remove();

  // 3. Editable input focused
  const withInput = createNativeConvMenu(doc);
  const input = doc.createElement('input');
  doc.body.appendChild(input);
  input.focus();
  input.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  assert.equal(withInput.getDeleteClicks(), 0);
  input.remove();

  // 4. Modifier keys held
  withInput.popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', ctrlKey: true, bubbles: true, cancelable: true }));
  assert.equal(withInput.getDeleteClicks(), 0);

  // 5. Powertools disabled
  await getEnv().change({ enabled: false });
  await new Promise(r => setImmediate(r));
  withInput.popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  assert.equal(withInput.getDeleteClicks(), 0);

  // 6. Re-enable then dispose
  await getEnv().change({ enabled: true });
  await new Promise(r => setImmediate(r));
  win.__agyPowertools.dispose();
  withInput.popup.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  assert.equal(withInput.getDeleteClicks(), 0);
});

test('Powertools Running-group menu supports D to open ConversationDeleteDialog and Enter to confirm (respecting Cancel focus and Escape)', async t => {
  const { win, doc, deletedIds } = setupNativeUiDom(t);
  await new Promise(r => setImmediate(r));

  const runItem = doc.createElement('div');
  runItem.className = 'pt-run-item';
  runItem.setAttribute('data-conversation-id', 'conv-run-1');
  doc.body.appendChild(runItem);

  // Open Powertools conversation context menu via right-click
  runItem.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 }));
  const convMenu = doc.querySelector('[data-testid="agy-conv-context-menu"]');
  assert.ok(convMenu, 'Powertools conversation context menu should open');

  // Press D to open Powertools ConversationDeleteDialog
  convMenu.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  const deleteDialog = doc.querySelector('[data-testid="agy-conv-delete-dialog"]');
  assert.ok(deleteDialog, 'ConversationDeleteDialog should open');
  const confirmBtn = deleteDialog.querySelector('[data-testid="agy-conv-delete-confirm"]');
  const cancelBtn = Array.from(deleteDialog.querySelectorAll('button')).find(b => b !== confirmBtn);
  assert.equal(doc.activeElement, confirmBtn, 'Delete confirm button should be auto-focused');

  // When Cancel is focused, Enter must NOT delete
  cancelBtn.focus();
  cancelBtn.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  await new Promise(r => setImmediate(r));
  assert.deepEqual(deletedIds, []);

  // Pressing Escape closes the dialog without deleting
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 20));
  assert.equal(doc.querySelector('[data-testid="agy-conv-delete-dialog"]'), null);
  assert.deepEqual(deletedIds, []);

  // Re-open via contextmenu -> D -> Enter confirms deletion
  runItem.dispatchEvent(new win.MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: 50, clientY: 60 }));
  const convMenu2 = doc.querySelector('[data-testid="agy-conv-context-menu"]');
  assert.ok(convMenu2);
  convMenu2.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'd', code: 'KeyD', bubbles: true, cancelable: true }));
  const deleteDialog2 = doc.querySelector('[data-testid="agy-conv-delete-dialog"]');
  assert.ok(deleteDialog2);
  doc.dispatchEvent(new win.KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
  await new Promise(r => setTimeout(r, 20));
  assert.deepEqual(deletedIds, ['conv-run-1']);
});
