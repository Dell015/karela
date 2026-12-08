// Run with: node scripts/check-android-permissions.cjs
/* global __dirname */
// Native APIs are mocked: these checks never request real permissions or send notifications.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const flush = () => new Promise(resolve => setImmediate(resolve));
const permission = (status, canAskAgain = status !== 'granted') => ({ status, canAskAgain, granted: status === 'granted', expires: 'never' });
let passed = 0;

function load(relative, mocks, globals = {}) {
  const exports = {};
  const code = ts.transpileModule(fs.readFileSync(path.join(root, relative), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  }).outputText;
  vm.runInNewContext(code, {
    exports,
    require: name => { assert.ok(name in mocks, `Unexpected native dependency: ${name}`); return mocks[name]; },
    console,
    ...globals,
  }, { filename: relative });
  return exports;
}

function motionFixture({ api = 34, os = 'android', expoGo = false, available = true, initial = permission('granted'), requested, pending } = {}) {
  const calls = [];
  const alerts = [];
  let current = initial;
  const sensors = { Pedometer: {
    isAvailableAsync: async () => { calls.push('hardware'); return available; },
    getPermissionsAsync: async () => { calls.push('read'); return current; },
    requestPermissionsAsync: async () => { calls.push('request'); current = await (pending ?? requested ?? current); return current; },
  } };
  const mocks = {
    'expo-constants': { __esModule: true, default: { executionEnvironment: expoGo ? 'storeClient' : 'standalone' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
    'expo-sensors': sensors,
    'react-native': { Platform: { OS: os, Version: api }, Alert: { alert: (...args) => alerts.push(args) }, Linking: { openSettings: async () => calls.push('settings') } },
  };
  const helper = load('services/motionPermissions.ts', mocks);
  return { calls, alerts, mocks, helper, setPermission: value => { current = value; } };
}

function mountShield(fixture) {
  const states = [];
  const timers = new Map();
  let effect, activate, steps;
  let stateIndex = 0, timerId = 0, watches = 0, removes = 0;
  fixture.mocks.react = {
    useState: initial => { const i = stateIndex++; states[i] = initial; return [initial, value => { states[i] = value; }]; },
    useRef: value => ({ current: value }),
    useEffect: callback => { effect = callback; },
  };
  fixture.mocks['react-native'].AppState = {
    addEventListener: (_, listener) => { activate = listener; return { remove: () => { activate = undefined; } }; },
  };
  fixture.mocks['expo-sensors'].Pedometer.watchStepCount = listener => {
    watches++;
    steps = listener;
    return { remove: () => { removes++; steps = undefined; } };
  };
  fixture.mocks['@/services/motionPermissions'] = fixture.helper;
  const hook = load('hooks/useMotionShield.ts', fixture.mocks, {
    setTimeout: (callback, delay) => { assert.equal(delay, 5000); const id = ++timerId; timers.set(id, callback); return id; },
    clearTimeout: id => timers.delete(id),
  });
  hook.useMotionShield();
  const cleanup = effect();
  return { states, timers, cleanup, activate: () => activate?.('active'), step: count => steps?.({ steps: count }), watches: () => watches, removes: () => removes };
}

async function check(name, run) {
  await run();
  passed++;
  console.log('PASS ' + name);
}

async function main() {
  for (const api of [24, 25, 26, 27, 28]) {
    await check(`Android API ${api}: steps do not request a runtime permission`, async () => {
      const f = motionFixture({ api, initial: permission('denied') });
      assert.equal((await f.helper.getMotionPermission(true)).status, 'granted');
      assert.deepEqual(f.calls, ['hardware']);
      assert.equal(f.helper.requiresMotionPermission(), false);
    });
  }
  for (const api of [29, 30, 31, 32, 33, 34, 35, 36, 37]) {
    await check(`Android API ${api}: request physical activity only when permitted`, async () => {
      const f = motionFixture({ api, initial: permission('undetermined'), requested: permission('granted') });
      assert.equal((await f.helper.getMotionPermission(true)).status, 'granted');
      assert.deepEqual(f.calls, ['hardware', 'read', 'request']);
    });
  }
  for (const api of [28, 29, 33, 34, 36, 37]) {
    await check(`Android Expo Go API ${api}: no sensor calls or impossible settings alert`, async () => {
      const f = motionFixture({ api, expoGo: true });
      assert.equal((await f.helper.getMotionPermission(true)).status, 'expo-go');
      const hook = mountShield(f);
      await flush();
      hook.activate();
      await flush();
      assert.deepEqual(f.calls, []);
      assert.equal(f.alerts.length, 0);
      assert.equal(hook.states[2], false);
      assert.equal(hook.watches(), 0);
      hook.cleanup();
    });
  }
  await check('iOS Expo Go keeps its motion permission request', async () => {
    const f = motionFixture({ os: 'ios', expoGo: true, initial: permission('undetermined'), requested: permission('granted') });
    assert.equal((await f.helper.getMotionPermission(true)).status, 'granted');
    assert.deepEqual(f.calls, ['hardware', 'read', 'request']);
  });
  await check('permanent denial and missing hardware remain distinct', async () => {
    const denied = motionFixture({ initial: permission('denied', false) });
    assert.equal((await denied.helper.getMotionPermission(true)).status, 'denied');
    assert.deepEqual(denied.calls, ['hardware', 'read']);
    const missing = motionFixture({ available: false });
    assert.equal((await missing.helper.getMotionPermission(true)).status, 'unavailable');
    assert.deepEqual(missing.calls, ['hardware']);
  });
  await check('supported Android denial provides Android settings guidance', async () => {
    const f = motionFixture({ initial: permission('denied', false) });
    const hook = mountShield(f);
    await flush();
    assert.equal(f.alerts[0][0], 'Allow physical activity');
    assert.match(f.alerts[0][1], /Permissions.*\n2\. Tap Physical activity/);
    assert.doesNotMatch(f.alerts[0][1], /Privacy & Security|Motion & Fitness/);
    assert.equal(hook.states[2], true);
    hook.cleanup();
  });
  await check('return from Settings starts one watcher and clears denied state', async () => {
    const f = motionFixture({ initial: permission('denied', false) });
    const hook = mountShield(f);
    await flush();
    f.setPermission(permission('granted'));
    hook.activate();
    await flush();
    hook.activate();
    await flush();
    assert.equal(hook.watches(), 1);
    assert.equal(hook.states[2], false);
    assert.equal(f.alerts.length, 1);
    hook.step(4);
    assert.equal(hook.states[0], true);
    assert.equal(hook.states[1], 4);
    hook.cleanup();
    assert.equal(hook.removes(), 1);
    assert.equal(hook.timers.size, 0);
  });
  await check('permission prompt active events do not duplicate requests', async () => {
    let resolvePermission;
    const pending = new Promise(resolve => { resolvePermission = resolve; });
    const f = motionFixture({ initial: permission('undetermined'), pending });
    const hook = mountShield(f);
    await flush();
    hook.activate();
    hook.activate();
    await flush();
    assert.equal(f.calls.filter(call => call === 'request').length, 1);
    resolvePermission(permission('granted'));
    await flush();
    assert.equal(hook.watches(), 1);
    hook.cleanup();
  });
  await check('unmount during a permission request creates no stale UI or watcher', async () => {
    let resolvePermission;
    const pending = new Promise(resolve => { resolvePermission = resolve; });
    const f = motionFixture({ initial: permission('undetermined'), pending });
    const hook = mountShield(f);
    await flush();
    hook.cleanup();
    resolvePermission(permission('denied'));
    await flush();
    assert.equal(f.alerts.length, 0);
    assert.equal(hook.watches(), 0);
  });
  await check('permission revocation stops step updates and movement timeout', async () => {
    const f = motionFixture();
    const hook = mountShield(f);
    await flush();
    hook.step(3);
    f.setPermission(permission('denied', false));
    hook.activate();
    await flush();
    assert.equal(hook.states[0], false);
    assert.equal(hook.states[2], true);
    assert.equal(hook.removes(), 1);
    assert.equal(hook.timers.size, 0);
    hook.cleanup();
  });
  for (const os of ['android', 'ios']) {
    await check(`${os} reminders: a retryable denial can request permission`, async () => {
      const calls = [];
      const reminders = load('services/reminders.ts', {
        'react-native': { Platform: { OS: os }, Linking: {} },
        'expo-notifications': {
          AndroidImportance: { DEFAULT: 3 },
          getPermissionsAsync: async () => permission('denied', true),
          setNotificationChannelAsync: async () => calls.push('channel'),
          requestPermissionsAsync: async () => { calls.push('request'); return permission('granted'); },
        },
      });
      assert.equal(await reminders.ensureNotificationPermission(), true);
      assert.deepEqual(calls, os === 'android' ? ['channel', 'request'] : ['request']);
    });
  }
  await check('reminders do not re-request blocked or already granted permissions', async () => {
    for (const current of [permission('denied', false), permission('granted')]) {
      const reminders = load('services/reminders.ts', {
        'react-native': { Platform: { OS: 'android' }, Linking: {} },
        'expo-notifications': { getPermissionsAsync: async () => current },
      });
      assert.equal(await reminders.ensureNotificationPermission(), current.status === 'granted');
    }
  });
  for (const api of [28, 30, 34]) {
    await check(`Expo Go API ${api}: location help names Expo Go and never requests background`, async () => {
      const alerts = [];
      const manager = load('services/PermissionsManager.ts', {
        '@react-native-async-storage/async-storage': { __esModule: true, default: {} },
        'expo-constants': { __esModule: true, default: { executionEnvironment: 'storeClient' }, ExecutionEnvironment: { StoreClient: 'storeClient' } },
        'expo-location': {},
        'react-native': { Platform: { OS: 'android', Version: api }, Alert: { alert: (...args) => alerts.push(args) }, Linking: {} },
      }).PermissionManager;
      await manager.requestBackgroundForRun();
      assert.equal(alerts.length, 0);
      manager.showDeniedAlert();
      assert.match(alerts[0][1], /Expo Go settings/);
      assert.equal(alerts[0][1].includes('Allow only while using'), api >= 29);
      assert.equal(alerts[0][1].includes('precise location'), api >= 31);
    });
  }
  console.log(`\n${passed} Android permission compatibility checks passed. Native UI still needs device testing.`);
}

main().catch(error => { console.error(error); process.exitCode = 1; });
