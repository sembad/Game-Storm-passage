import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const template = readFileSync(new URL('../storm-passage-inline-template.xml', import.meta.url), 'utf8');
const modelSource = template.slice(template.indexOf('class WaterSprayResponse {'), template.indexOf('class MaritimeFleet {'));
assert.ok(modelSource.includes('class MaritimeSimulation {'));
const { WaterSprayResponse, MaritimeSimulation } = await import('data:text/javascript;base64,' + Buffer.from(modelSource + '\nexport { WaterSprayResponse, MaritimeSimulation };').toString('base64'));

const nativeBoatStart = template.indexOf('const Fi=[];');
const nativeBoatEnd = template.indexOf('class Sf{', nativeBoatStart);
assert.ok(nativeBoatStart > 0 && nativeBoatEnd > nativeBoatStart);
const nativeBoatSource = template.slice(nativeBoatStart, nativeBoatEnd);
const fleetSource = template.slice(template.indexOf('class MaritimeFleet {'), template.indexOf('class MaritimeHud {'));
const mathSource = `
const he = (value, low, high) => Math.max(low, Math.min(high, value));
const Je = (value, target, rate, dt) => value + (target - value) * (1 - Math.exp(-rate * dt));
const It = (low, high, value) => { const t = he((value - low) / (high - low), 0, 1); return t * t * (3 - 2 * t); };
class L {
  constructor() { this.set(0, 0, 0); }
  set(x, y, z) { Object.assign(this, { x, y, z }); return this; }
  multiplyScalar(scale) { this.x *= scale; this.y *= scale; this.z *= scale; return this; }
  addScaledVector(vector, scale) { this.x += vector.x * scale; this.y += vector.y * scale; this.z += vector.z * scale; return this; }
}
class nn { setFromEuler() { return this; } }
class qe { set() { return this; } }
`;
const physics = await import('data:text/javascript;base64,' + Buffer.from(mathSource + nativeBoatSource + modelSource + fleetSource + '\nexport { Mf, MaritimeSimulation, MaritimeFleet };').toString('base64'));

function physicsFleet() {
  const fleet = Object.create(physics.MaritimeFleet.prototype);
  fleet.simulation = new physics.MaritimeSimulation(new physics.Mf(), () => new physics.Mf());
  fleet.sea = { height: () => 0, rogue: { height: () => 0 } };
  fleet.spray = {};
  fleet.post = { waterSettings: { amount: 1 } };
  return fleet;
}

function sail(fleet, seconds) {
  for (let step = 0; step < seconds * 60; step++) fleet.step(1 / 60, { thrust: 0, turn: 0 }, step / 60);
}

function body() {
  return {
    position: { x: 0, y: 0, z: 0, set(x, y, z) { Object.assign(this, { x, y, z }); } },
    speed: 0, heading: 0, slam: 0, autoCruise: false, initialized: true,
  };
}

function simulation() { return new MaritimeSimulation(body(), body); }
function advance(sim, seconds) { for (let step = 0; step < Math.ceil(seconds * 10); step++) sim.update(.1); }
function alongside(helper, target) {
  helper.body.position.set(target.body.position.x + 16, 0, target.body.position.z);
  helper.body.speed = target.body.speed = 0;
}

test('the fleet has five real NPC states and two different emergencies', () => {
  const sim = simulation();
  assert.equal(sim.ships.length, 6);
  assert.equal(sim.get('bahari').state, 'damaged');
  assert.equal(sim.get('sinar').state, 'sinking');
  assert.equal(sim.ships.filter(ship => ship.kind === 'rescue').length, 2);
});

test('wave impacts and speed increase lens spray', () => {
  const calm = new WaterSprayResponse();
  const fast = new WaterSprayResponse();
  const impact = new WaterSprayResponse();
  calm.update(.1, { speed: 0, impact: 0, storm: 0 });
  fast.update(.1, { speed: 25, impact: 0, storm: .8 });
  impact.update(.1, { speed: 25, impact: 1, storm: .8 });
  assert.ok(fast.strength > calm.strength);
  assert.ok(impact.strength > fast.strength * 2);
});

test('zero intensity completely removes lens spray and intensity is proportional', () => {
  const low = new WaterSprayResponse(), high = new WaterSprayResponse();
  const vessel = { speed: 20, impact: 1, storm: 1 };
  assert.equal(low.update(.1, vessel, 0), 0);
  low.update(.1, vessel, .5);
  high.update(.1, vessel, 1.5);
  assert.ok(Math.abs(high.strength - low.strength * 3) < .00001);
});

test('spray drains after an impact and stops draining when paused', () => {
  const spray = new WaterSprayResponse();
  spray.update(.1, { speed: 0, impact: 1, storm: 0 });
  const wet = spray.wetness;
  spray.update(0, { speed: 0, impact: 0, storm: 0 });
  assert.equal(spray.wetness, wet);
  spray.update(.2, { speed: 0, impact: 0, storm: 0 });
  assert.ok(spray.wetness < wet);
});

test('invalid numbers cannot create invalid shader values', () => {
  const spray = new WaterSprayResponse();
  spray.update(NaN, { speed: Infinity, impact: NaN, storm: -8 }, Infinity);
  assert.ok(Number.isFinite(spray.wetness));
  assert.equal(spray.strength, 0);
});

test('repair cannot complete from a distance', () => {
  const sim = simulation();
  assert.equal(sim.beginAssistance('bahari'), true);
  advance(sim, 8);
  assert.equal(sim.player.task.progress, 0);
  assert.equal(sim.repairedShips, 0);
  assert.equal(sim.get('bahari').engineBroken, true);
});

test('a nearby moving ship must slow down before a rescue', () => {
  const sim = simulation();
  const target = sim.get('bahari');
  alongside(sim.player, target);
  sim.player.body.speed = 12;
  sim.beginAssistance(target.id);
  advance(sim, 2);
  assert.equal(sim.player.task.progress, 0);
  sim.player.body.speed = 0;
  advance(sim, 1);
  assert.ok(sim.player.task.progress > 0);
});

test('repair pumps out water and restores the actual engine and hull', () => {
  const sim = simulation();
  const target = sim.get('bahari');
  alongside(sim.player, target);
  sim.beginAssistance(target.id);
  advance(sim, 7.5);
  assert.equal(target.engineBroken, false);
  assert.equal(target.flood, 0);
  assert.equal(target.hull, 88);
  assert.equal(target.state, 'sailing');
  assert.equal(target.assignedTo, null);
  assert.equal(sim.player.task, null);
  assert.equal(sim.repairedShips, 1);
  advance(sim, 1);
  assert.equal(sim.repairedShips, 1);
});

test('a sinking crew is evacuated exactly once and its ship is not magically repaired', () => {
  const sim = simulation();
  const target = sim.get('sinar');
  alongside(sim.player, target);
  sim.beginAssistance(target.id);
  advance(sim, 5.5);
  assert.equal(sim.rescuedCrew, 4);
  assert.equal(target.crew, 0);
  assert.equal(target.state, 'wrecked');
  assert.equal(target.engineBroken, true);
  assert.equal(sim.beginAssistance(target.id), false);
  advance(sim, 1);
  assert.equal(sim.rescuedCrew, 4);
});

test('NPC rescuers autonomously choose and help another NPC', () => {
  const sim = simulation();
  sim.elapsed = 13;
  sim.update(.1);
  const target = sim.get('sinar');
  const helper = sim.get(target.assignedTo);
  assert.ok(helper);
  assert.equal(helper.kind, 'rescue');
  assert.notEqual(helper, sim.player);
  alongside(helper, target);
  advance(sim, 5.5);
  assert.equal(target.crew, 0);
  assert.equal(sim.rescuedCrew, 4);
});

test('a player can take over an NPC assignment without duplicate rescue jobs', () => {
  const sim = simulation();
  sim.elapsed = 13;
  sim.update(.1);
  const target = sim.get('sinar');
  const previous = sim.get(target.assignedTo);
  assert.ok(previous.task);
  assert.equal(sim.beginAssistance(target.id), true);
  assert.equal(previous.task, null);
  assert.equal(target.assignedTo, 'player');
  assert.equal(sim.ships.filter(ship => ship.task?.targetId === target.id).length, 1);
});

test('SOS assigns the nearest available NPC to the damaged player', () => {
  const sim = simulation();
  assert.equal(sim.requestHelp(), false);
  assert.equal(sim.startDrill(), true);
  const nearest = sim.ships.filter(ship => ship.kind === 'rescue').sort((a, b) => MaritimeSimulation.distance(a, sim.player) - MaritimeSimulation.distance(b, sim.player))[0];
  assert.equal(sim.requestHelp(), true);
  assert.equal(sim.requestHelp(), false);
  sim.update(.1);
  assert.equal(sim.player.assignedTo, nearest.id);
  alongside(nearest, sim.player);
  advance(sim, 7.5);
  assert.equal(sim.player.engineBroken, false);
  assert.equal(sim.player.sos, false);
  assert.equal(sim.player.assignedTo, null);
  assert.equal(sim.repairedShips, 1);
});

test('a wrecked player can be evacuated and continue in a replacement ship', () => {
  const sim = simulation();
  sim.player.hull = 0;
  sim.update(.1);
  assert.equal(sim.player.state, 'wrecked');
  const helper = sim.get(sim.player.assignedTo);
  assert.ok(helper);
  alongside(helper, sim.player);
  advance(sim, 5.5);
  assert.equal(sim.player.state, 'sailing');
  assert.equal(sim.player.hull, 80);
  assert.equal(sim.player.flood, 0);
  assert.equal(sim.player.engineBroken, false);
  assert.equal(sim.rescuedCrew, 1);
  assert.equal(sim.player.crew, 1);
  assert.equal(sim.player.body.initialized, false);
});

test('pausing freezes flood, tasks and fleet time', () => {
  const sim = simulation();
  alongside(sim.player, sim.get('bahari'));
  sim.beginAssistance('bahari');
  const flood = sim.get('sinar').flood;
  sim.update(0);
  assert.equal(sim.elapsed, 0);
  assert.equal(sim.player.task.progress, 0);
  assert.equal(sim.get('sinar').flood, flood);
});

test('manual helm input cancels autopilot and releases the target', () => {
  const sim = simulation();
  sim.beginAssistance('bahari');
  const helm = sim.helmFor(sim.player, { thrust: .8, turn: .5 });
  assert.equal(sim.player.task, null);
  assert.equal(sim.get('bahari').assignedTo, null);
  assert.equal(helm.thrust, .8);
  assert.equal(helm.turn, .5);
});

test('a broken engine cannot propel the boat or start a help mission', () => {
  const sim = simulation();
  sim.startDrill();
  assert.equal(sim.beginAssistance('bahari'), false);
  const helm = sim.helmFor(sim.player, { thrust: 1, turn: 1 });
  assert.equal(helm.thrust, 0);
  assert.ok(helm.speedLimit < 1);
});

test('wave damage comes from actual strong hull slams and has a cooldown', () => {
  const sim = simulation();
  sim.player.body.speed = 20;
  sim.player.body.slam = .3;
  sim.update(.1);
  assert.equal(sim.player.hull, 100);
  sim.player.body.slam = 1;
  sim.update(.1);
  const hull = sim.player.hull;
  assert.ok(hull < 100);
  sim.update(.1);
  assert.equal(sim.player.hull, hull);
});

test('collisions separate hulls and apply damage without counting every frame', () => {
  const sim = simulation();
  const target = sim.get('bahari');
  target.body.position.set(3, 0, 0);
  sim.player.body.speed = 12;
  sim.resolveCollisions();
  assert.ok(MaritimeSimulation.distance(sim.player, target) >= 8.19);
  assert.ok(sim.player.hull < 100);
  const hull = sim.player.hull;
  sim.resolveCollisions();
  assert.equal(sim.player.hull, hull);
});

test('a repair changes to evacuation if the target starts sinking', () => {
  const sim = simulation();
  const target = sim.get('bahari');
  alongside(sim.player, target);
  sim.beginAssistance(target.id);
  sim.player.task.progress = .9;
  target.flood = 67.99;
  sim.update(.1);
  assert.equal(sim.player.task.kind, 'rescue');
  assert.ok(sim.player.task.progress < .1);
});

test('canceling assistance releases both sides of the assignment', () => {
  const sim = simulation();
  sim.beginAssistance('bahari');
  sim.cancelTask(sim.player);
  assert.equal(sim.player.task, null);
  assert.equal(sim.get('bahari').assignedTo, null);
});

test('real boat physics brings player autopilot alongside and completes repair', () => {
  const fleet = physicsFleet();
  const events = [];
  fleet.simulation.onEvent = message => events.push(message);
  fleet.simulation.beginAssistance('bahari');
  sail(fleet, 40);
  assert.ok(events.some(message => message.startsWith('Kapal Anda memperbaiki Bahari')), events.join('\n'));
  assert.equal(fleet.simulation.get('bahari').engineBroken, false);
  assert.equal(fleet.simulation.player.task, null);
});

test('real boat physics lets a SAR boat arrive and repair the player after SOS', () => {
  const fleet = physicsFleet();
  const events = [];
  fleet.simulation.onEvent = message => events.push(message);
  fleet.simulation.startDrill();
  fleet.simulation.requestHelp();
  sail(fleet, 40);
  assert.equal(fleet.simulation.player.engineBroken, false, events.join('\n'));
  assert.equal(fleet.simulation.player.sos, false);
  assert.ok(events.some(message => message.includes('memperbaiki Kapal Anda')));
});

test('real boat physics lets the fleet evacuate a sinking NPC autonomously', () => {
  const fleet = physicsFleet();
  sail(fleet, 42);
  assert.equal(fleet.simulation.get('sinar').crew, 0);
  assert.equal(fleet.simulation.get('sinar').state, 'wrecked');
  assert.equal(fleet.simulation.rescuedCrew, 4);
});

test('player assistance also completes while actual hull physics rides moving storm waves', () => {
  const fleet = physicsFleet();
  fleet.sea.height = (x, z) => 2.2 * Math.sin(z * .065 + fleet.simulation.elapsed * 1.2) + .8 * Math.sin(x * .11 - fleet.simulation.elapsed * .8);
  const events = [];
  fleet.simulation.onEvent = message => events.push(message);
  fleet.simulation.beginAssistance('bahari');
  sail(fleet, 45);
  assert.ok(events.some(message => message.startsWith('Kapal Anda memperbaiki Bahari')), events.join('\n'));
  assert.ok(Number.isFinite(fleet.simulation.player.body.position.y));
});
