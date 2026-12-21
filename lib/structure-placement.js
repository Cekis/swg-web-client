import { LoginError } from './login.js';
import { footprintFor, Lots, rotationOf, templateParams } from './placement.js';
import { placeStructure } from './world-messages.js';

const RANGE = 128; // The overhead placement camera keeps the cursor near the player.

// One placement session per EnterStructurePlacementModeMessage. The deed ID
// stays in the gateway; the browser only proposes a position and quarter turn.
export class StructurePlacement {
  #deed;
  #fp;
  #lots;
  #terrain;
  #origin;
  template;

  constructor({ deed, template }, { read, objects, actor, terrain }) {
    const fp = footprintFor(read, template);
    if (!fp) throw new LoginError('unsupported');
    this.#deed = deed;
    this.#fp = fp;
    this.template = template;
    this.#terrain = terrain;
    this.#lots = new Lots(terrain?.info?.chunkWidth || 8, terrain?.info?.mapWidth);
    const self = objects.get(actor);
    this.#origin = self?.position;
    // Same sources as LotManagerNotification and NoBuildNotification: world
    // objects whose shared template declares a footprint or no-build radius.
    const seen = new Map();
    for (const o of objects.values()) {
      if (!o.present || o.parent !== '0' || !o.position || typeof o.template !== 'string') continue;
      if (!/^object\/(?:building|installation|static|tangible)\//.test(o.template)) continue;
      let info = seen.get(o.template);
      if (!info) {
        const params = templateParams(read, o.template);
        info = { fp: params.structureFootprintFileName ? footprintFor(read, o.template) : undefined, noBuild: params.noBuildRadius };
        seen.set(o.template, info);
      }
      if (info.fp) this.#lots.add(info.fp, o.position, rotationOf(o.rotation ?? [0,0,0,1]));
      if (info.noBuild > 0) this.#lots.noBuild(o.position, info.noBuild);
    }
  }

  // Chunk extent and water as LotManager reads them from the terrain object.
  #probe() {
    const t = this.#terrain, w = this.#lots.chunk;
    if (t?.lotExtent && t?.waterLot) return {
      extent:(x,z)=>t.lotExtent(x,z),
      water:(x,z)=>t.waterLot(x,z),
    };
    // No approximation: without the generated lot extents and the baked
    // water map, every lot reports noTerrain.
    return {};
  }

  view() {
    const { width, height, pivotX, pivotZ, cells, box, structureTolerance } = this.#fp;
    const near = this.#origin ? this.#lots.near(this.#origin[0], this.#origin[2], RANGE) : { lots:[], circles:[] };
    return { type:'placement', template:this.template, chunk:this.#lots.chunk, origin:this.#origin, range:RANGE, ...near,
      footprint:{ width, height, pivotX, pivotZ, cells:[...cells], box, tolerance:structureTolerance } };
  }

  check({ x, z, rotation }) {
    if (![x, z].every(Number.isFinite) || ![0,1,2,3].includes(rotation)) throw new LoginError('invalidMessage');
    if (this.#origin && Math.hypot(x - this.#origin[0], z - this.#origin[2]) > RANGE) throw new LoginError('range');
    const r = this.#lots.evaluate(this.#fp, x, z, rotation, this.#probe());
    return { ok:r.ok, reason:r.reason, lot:r.lot, at:r.at, rise:r.rise, rotation,
      lots:r.lots.filter(l => l.type).map(l => [l.x, l.z, l.type, l.blocked ? 1 : 0]) };
  }

  // Native only submits a lot its own LotManager accepts.
  place(action, character, sequence) {
    const result = this.check(action);
    if (!result.ok) return { result };
    return { result, packet:placeStructure(character, sequence, this.#deed, result.at[0], result.at[2], action.rotation) };
  }
}
