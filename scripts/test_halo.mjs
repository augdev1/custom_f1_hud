import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeTelemetry, connectionState} from '../backend/static/halo-model.js';

test('real UDP frame and legacy percentage payload normalize consistently', () => {
  const a = normalizeTelemetry({type:'telemetry', data:{speed:284, gear:7, throttle:0.8, brake:0, engineRPM:12000, maxRPM:13500, ersStoreEnergy:3120000, drs:1, tyresSurfaceTemperature:[91,92,93,94]}});
  const b = normalizeTelemetry({speed:284, gear:7, throttle:80, brake:0, engine_rpm:12000, max_rpm:13500, ers_store:78, drs:1, tyre_surface_temp:[91,92,93,94]});
  assert.deepEqual(a,b);
  assert.equal(a.throttle,80); assert.equal(a.ers,78);
  assert.deepEqual(a.tyres,{fl:93,fr:94,rl:91,rr:92});
});
test('zero battery, reverse, neutral and full pedal values remain valid', () => {
  assert.equal(normalizeTelemetry({ersStoreEnergy:0}).ers,0);
  assert.equal(normalizeTelemetry({gear:-1}).gear,'R');
  assert.equal(normalizeTelemetry({gear:0}).gear,'N');
  assert.equal(normalizeTelemetry({gear:8, throttle:1}).throttle,100);
  assert.equal(normalizeTelemetry({brake:100}).brake,100);
});
test('malformed values never poison render geometry; DRS has three states', () => {
  const f=normalizeTelemetry({speed:'bad',engineRPM:Infinity,throttle:-10,brake:200,ers_store:300,gear:20});
  assert.equal(f.speed,0); assert.equal(f.rpm,0); assert.equal(f.throttle,0);
  assert.equal(f.brake,100); assert.equal(f.ers,100); assert.equal(f.gear,'N');
  assert.equal(normalizeTelemetry({drsAllowed:1}).drs,'READY');
  assert.equal(normalizeTelemetry({drs:1}).drs,'ON');
  assert.equal(normalizeTelemetry({drs:0}).drs,'OFF');
});
test('connected WebSocket is not mistaken for live game telemetry', () => {
  assert.equal(connectionState(true,null,10000),'WAITING');
  assert.equal(connectionState(true,9000,10000),'LIVE');
  assert.equal(connectionState(true,7000,10000),'STALE');
  assert.equal(connectionState(false,9000,10000),'OFFLINE');
});

test('halo.js module initializes and draws without runtime errors', async () => {
  let fillCalls = 0;
  const ctx = new Proxy({}, {
    get(_, prop) {
      if (prop === 'roundRect') return undefined;
      if (prop === 'createLinearGradient' || prop === 'createRadialGradient') {
        return () => ({ addColorStop: () => {} });
      }
      if (prop === 'getImageData') return () => ({ data: new Uint8ClampedArray(100) });
      if (prop === 'fill') return () => { fillCalls++; };
      return () => {};
    }
  });
  globalThis.Path2D = class { moveTo(){} lineTo(){} bezierCurveTo(){} quadraticCurveTo(){} closePath(){} };
  globalThis.document = {
    createElement: () => ({ getContext: () => ctx, width: 1200, height: 480 }),
    getElementById: (id) => id === 'haloCanvas'
      ? { getContext: () => ctx, width: 2400, height: 960, getBoundingClientRect: () => ({ x: 0, y: 0, width: 1200, height: 480 }) }
      : { onclick: null, textContent: '', classList: { toggle: () => {} }, addEventListener: () => {}, getBoundingClientRect: () => ({ x: 0, y: 0, width: 100, height: 20 }) },
    body: { classList: { toggle: () => {}, add: () => {}, remove: () => {} } },
    addEventListener: () => {}
  };
  globalThis.window = { toggleLock: null, addEventListener: () => {}, pywebview: null, innerWidth: 1200, innerHeight: 480 };
  globalThis.requestAnimationFrame = () => 1;
  globalThis.location = { protocol: 'http:', hostname: '127.0.0.1', search: '' };
  globalThis.performance = { now: () => Date.now() };
  globalThis.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}) });
  globalThis.WebSocket = class { constructor() {} close() {} };

  const mod = await import('../backend/static/halo.js');
  assert.ok(fillCalls > 0, 'Expected drawHUD() to render Canvas shapes on startup');
  const norm = mod.normalizeTelemetry({ speed: 301, gear: 8, drivers: [{ pos: 'P1', name: 'VERSTAPPEN', teamColor: '#3671C6', gap: 'LEADER', isPlayer: true }, { pos: 'P2', name: 'NORRIS', teamColor: '#FF8000', gap: '+0.412', isPlayer: false }] });
  assert.equal(norm.drivers[0].name, 'VERSTAPPEN');
  assert.equal(norm.drivers[1].gap, '+0.412');
});
