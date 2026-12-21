import { outsideFloor, hasFloor } from './world-floor.js';
import { chaseData } from './chase.js';
import { floorAt, walk } from '../public/navigation.js';
import { EntityIndex } from './entities.js';
import { Inventory } from './inventory.js';
import { previewInventory } from './preview-inventory.js';
import { Strings } from './strings.js';
import { LoginError } from './login.js';
import { movement, stand } from './world-messages.js';

const yaw = ([x,y,z,w]) => Math.atan2(2 * (x*z+w*y), 1-2*(x*x+y*y));
const distance = (a,b) => Math.hypot(a[0]-b[0],a[1]-b[1],a[2]-b[2]);
const label = name => name?.replace(/([a-z])(\d)/gi, '$1 $2').replaceAll('_', ' ').replace(/\b\w/g, c => c.toUpperCase());
const idle = { forward: 0, right: 0, yaw: 0, run: false };
function display(rooms, pose, assets, objects = []) {
  const current = rooms[pose.room];
  const visible = new Set(current ? [current.index, ...current.links] : []);
  const cells = Array.from(visible, i => rooms[i]).filter(Boolean).map(({index, model, name, triangles, links, props, lights, fog, environment, doors}) =>
    ({index, model, name: label(name), triangles, links, ...(doors && {doors}),
      ...(lights && {lights}), ...(fog && {fog}), ...(environment && {environment}),
      props: props?.map(({template, matrix, previewModel, localLighting, originalStatic}) => ({
        model:previewModel || assets.object(template),matrix,...(localLighting && {localLighting:true}),...(originalStatic && {originalStatic:true})
      })).filter(p => p.model) }));
  return { type: 'view', ...(chaseData(assets) && {chase:chaseData(assets)}), pose, rooms: cells, archive: assets.archiveReady, objects, area: label(current?.name) || 'Scene' };
}

// Two authored intersections have opposite open portals 12 m apart.
// Their far wall is visible one room beyond the navigation neighborhood.
// Half extents come from the POB PRTS vertices in SWG coordinates.
const through = new Map([
  [6,  [7, 9,  [-82,-15,-68], [0,4,4]]],
  [9,  [7, 6,  [-70,-15,-68], [0,4,4]]],
  [8,  [7, 11, [-76,-15,-74], [4,4,0]]],
  [11, [7, 8,  [-76,-15,-62], [4,4,0]]],
  // At Hall 6 the junction bends. Both visible exits are trimmed arms.
  [19,  [20,24, [-54,-19,-136],[0,4,4]]],
  [21, [20,24, [-54,-19,-136],[0,4,4]]],
  [24, [20,21, [-42,-19,-136],[0,4,4]]],
]);
export function previewSightline(assets,rooms,start){
  const route=through.get(start);
  if(!route || assets.edition!=='hd' || !['core','full'].includes(assets.overlay?.library) ||
     rooms.length!==45)return;
  const [via,index,center,extent]=route;
  const near=rooms[start],mid=rooms[via],far=rooms[index];
  if(!near?.links.includes(via) || near.links.includes(index) || !mid?.links.includes(start) ||
     !mid.links.includes(index) || !far?.links.includes(via) || !far.lights?.length ||
     !far.fog?.enabled || !far.model)return;
  for(const i of [start,via,index]){
    const r=rooms[i];
    if(r.index!==i || !r.model || assets.sourceFor(r.model)!==
       'prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+i+'_'+r.name+'_mesh_r'+i+'.msh')return;
  }
  // The column is the largest foreground occluder through these openings.
  // Its approved sector material and sheets are also used in intersection 1.
  const props=[];
  if(via===7){
    const column=far.props?.find(p=>p.localLighting && p.previewModel &&
      assets.sourceFor(p.previewModel)==='sector:appearance/thm_dant_jedi_temple_pillar.apt');
    if(column)props.push({model:column.previewModel,matrix:column.matrix,localLighting:true});
  }
  // The other arms of each intersection expose the cave mouth, not the
  // whole next room. Axis and sign are in the original SWG X/Z space.
  const openings=start===19 ? [[21,[-42,-19,-136],0,1]] :
    via===20 ? [[19,[-48,-19,-130],2,1]] :
    extent[0]===0 ? [[8,[-76,-15,-62],2,1],[11,[-76,-15,-74],2,-1]] :
                    [[6,[-70,-15,-68],0,1],[9,[-82,-15,-68],0,-1]];
  const sides=[];
  for(const [id,at,axis,sign] of openings){
    const r=rooms[id];
    if(!mid.links.includes(id) || !r?.links?.includes(via) || near.links.includes(id) ||
       r.index!==id || !r.model || !r.lights?.length || !r.fog?.enabled ||
       assets.sourceFor(r.model)!=='prelit:appearance/mesh/poi_all_bunker_mad_bio_s01_r'+id+'_'+r.name+'_mesh_r'+id+'.msh')continue;
    sides.push({index:id,model:r.model,lights:r.lights,fog:r.fog,center:at,
      extent:axis===0?[0,4,4]:[4,4,0],arm:{axis,sign}});
  }
  const shell={index,model:far.model,lights:far.lights,fog:far.fog,center,extent,props,sides};
  if(start===19)shell.arm={axis:0,sign:-1};
  return shell;
}

// The bunker archive admits exactly two long sightlines with an exposed
// third portal. Reuse the material and placement data already checked by
// bunkerPassages and bunkerDoors. These records never enter scene.rooms.
function passageEnds(rooms,start){
  const list=start.passages;
  if(start.index===36){
    const end=list.find(s=>s.index===34);
    const door=rooms[34]?.doors?.find(d=>d.id===36 && d.other===35);
    // The nearest floor in 36 is beyond the 48 m release distance. Attach
    // closed leaves only to that distant shell. On approach the shell is
    // retired and the ordinary proximity animation takes over in 33.
    if(!end || !door || end.props || start.links.includes(34) ||
       !rooms[35]?.doors?.some(d=>d.id===door.id && d.other===34 && d.model===door.model))return list;
    const props=[1,-1].map(sign=>({model:door.model,localLighting:true,
      matrix:door.matrix.map((v,i)=>i%2===0 ? sign*v : v)}));
    return list.map(s=>s===end ? {...s,props} : s);
  }
  if(start.index===37 && list.length===1){
    // This cave turns twice. Reuse the same model as in room 38, so a
    // normal transition into the next cell needs no second model fetch.
    const near=list[0],far=rooms[38]?.passages?.find(s=>s.index===40);
    if(near.index===39 && far && far.heldDoor==null && !start.links.includes(40) &&
       far.entry.center.every((v,i)=>v===near.center[i]) &&
       far.entry.extent.every((v,i)=>v===near.extent[i]))
      return [near,{...far,entry:near.entry}];
  }
  return list;
}

// Whole distant shells share their cached shader with the same room on
// arrival. Supply only its receive heights, never a walkable remote floor.
function shellHeights(rooms,shell) {
  const far=rooms[shell.index];
  if(shell.sections || shell.arm || far?.model!==shell.model ||
     !far?.props?.length || !far.triangles?.length)return shell;
  let low=Infinity,high=-Infinity;
  for(const t of far.triangles){
    low=Math.min(low,t[1],t[4],t[7]);
    high=Math.max(high,t[1],t[4],t[7]);
  }
  return Number.isFinite(low) && Number.isFinite(high)
    ? {...shell,floorBand:[low,high]} : shell;
}

export function previewScene(assets, index) {
  const rooms = assets.building('object/building/general/shared_npe_space_dungeon.iff',true);
  const start = index == null ? rooms.find(r => r.name === 'hall8') : Number.isInteger(index) && index > 0 && rooms[index];
  if (!start) throw new LoginError('noScene');
  const position = index == null ? [-104, floorAt(start.triangles,-104,-32,-201,2), -201] : start.triangles[0]?.slice(0,3);
  const view = display(rooms, {room: start.index, position, yaw: 0, speed: 0}, assets);
  const shell=previewSightline(assets,rooms,start.index);
  if(shell)view.sightline=shellHeights(rooms,shell);
  if(assets.edition==='hd' && start.passages?.length)
    view.passages=passageEnds(rooms,start).map(end=>shellHeights(rooms,end));
  const inventory=previewInventory(assets,'portal');
  view.player=inventory.outfits.suit;
  if (index==null) view.inventory=inventory;
  if (start.name === 'hall8' && assets.character) {
    // A deterministic local encounter. Preview never uses an active session.
    const at = (x,z) => [x, floorAt(start.triangles,x,-32,z,12), z];
    const route = [at(-104.68,-197),at(-104.68,-189)];
    const model = assets.character('object/mobile/npe/shared_dressed_rakqua_guard_05.iff',[],undefined,'hall8');
    const guard = { kind:'actor', category:'Creature', location:'Hall 8', level:3, model,
      description:'A member of the station guard assigned to the east passage.' };
    if (route.every(p => p[1] != null)) view.objects.push(
      { ...guard, id:'patrol', life:1, name:'Venn Tal', position:route[0], rotation:[0,0,0,1], route,
        rows:[['Assignment','Corridor patrol'],['Unit','East watch']] },
      { ...guard, id:'watch', life:2, name:'Kara Sen', position:at(-103.55,-195.9), rotation:[0,1,0,0],
        rows:[['Assignment','Checkpoint'],['Unit','East watch']] },
      { id:'station', life:3, kind:'prop', category:'Terminal', name:'Station Terminal', location:'Hall 8',
        model:assets.object('object/tangible/terminal/shared_terminal_bank.iff','hall8'),
        position:at(-102.75,-198.35), rotation:[0,-0.92,0,0.392],
        description:'Issue a visitor pass or check the shuttle departure board.',
        rows:[['Service','East concourse'],['Access','Public']] },
      { id:'chest', kind:'prop', model:assets.object('object/tangible/container/loot/shared_placable_loot_crate_tech_chest.iff','hall8'),
        position:at(-105.45,-196.1), rotation:[-0.229753,0,0,0.973249] });
  }
  return view;
}

// The client requests directions. Only the gateway selects the actor, room,
// position, move sequence and sync stamp used on the game connection.
export class Scene {
  #assets;
  #actor;
  #emit;
  #peer;
  #objects;
  #visible = new Map();
  #inventory;
  strings;
  #cells = new Map();
  #rooms = [];
  #outside;
  #building;
  #pose;
  #scene;
  #input;
  #last;
  #due;
  #sequence = 0;
  #changed = false;
  #nextNearby = 0;
  #initial = true;
  #inputId = 0;
  #number;

  constructor(assets, actor, emit, peer, scene, number, entities) {
    this.#objects = entities || new EntityIndex(value => assets.template(value));
    this.strings = new Strings(assets);
    this.#assets = assets;
    this.#actor = actor.id;
    this.#inventory=new Inventory(this.#objects,actor.id,assets,this.strings);
    this.#emit = emit;
    this.#peer = peer;
    this.#scene = scene;
    this.#number = number;
  }

  #appearance(actor) {
    const gear = [];
    for (const {template,values,present} of this.#objects.children(actor?.id)) {
      if (present && /^object\/tangible\/(?:wearables|hair)\//.test(template)) gear.push({template,values});
    }
    return this.#assets.character?.(actor?.template,gear,actor?.values);
  }

  receive(event, at = performance.now()) {
    if (event.type === 'motion' && event.id === this.#actor) return;
    if (!this.#objects.apply(event, at)) return;
    this.#inventory.changed(event);
    if (event.type === 'transform' && event.id === this.#actor && this.#pose) {
      this.#input = undefined;
      this.start(true);
      return;
    }
    this.#changed = true;
  }

  setTerrain(terrain,exclusions) {
    this.#outside=outsideFloor(terrain,this.#scene.scene,exclusions);
    // The TRN may arrive either side of clientReady. Do not restart a room
    // or change an authoritative transform while its building streams in.
    if (this.#pose && this.#outside && this.#objects.get(this.#actor)?.parent==='0') this.start(true);
  }

  start(corrected = false) {
    const actor = this.#objects.get(this.#actor);
    const cell = this.#objects.get(actor?.parent);
    const building = this.#objects.get(cell?.parent);
    this.#building = building;
    this.#rooms = [];
    this.#cells.clear();
    if (actor?.parent==='0' && this.#outside) {
      this.#rooms[0]=this.#outside;
      this.#cells.set(0,'0');
    } else if (building?.template && building.position) {
      const all = this.#assets.building(building.template);
      for (const item of this.#objects.values()) {
        if (item.parent === building.id && all[item.index] && item.index > 0) this.#cells.set(item.index, item.id);
      }
      const current = cell.index || all.find(room =>
        actor.position && floorAt(room.triangles, ...actor.position, 0.25) != null)?.index;
      if (current) this.#cells.set(current, cell.id);
      for (const [index] of this.#cells) this.#rooms[index] = all[index];
    }
    const room = this.#roomFor(actor?.parent);
    this.#pose = { room, position: actor?.position || this.#scene.position,
      yaw: actor?.rotation ? yaw(actor.rotation) : this.#scene.yaw, speed: 0 };
    this.#initial = true;
    this.#view(corrected);
  }

  #roomFor(id) {
    for (const [index, networkId] of this.#cells) if (networkId === id) return index;
    return -1;
  }

  #coords() {
    const [x,y,z] = this.#pose.position;
    if (!this.#building?.position) return this.#pose.position;
    const [bx,by,bz] = this.#building.position;
    const angle = yaw(this.#building.rotation);
    return [bx+x*Math.cos(angle)+z*Math.sin(angle), by+y, bz+z*Math.cos(angle)-x*Math.sin(angle)];
  }

  target(id, life) {
    const item = this.#objects.get(id);
    if (!item?.present || !item.ready || !item.position || item.life !== life ||
        this.#visible.get(id) !== life || item.visible === false) return;
    const room = this.#rooms[this.#pose.room];
    const cell = this.#roomFor(item.parent);
    if (room ? cell !== room.index && !room.links.includes(cell) : item.parent !== '0') return;
    if (distance(item.position, this.#pose.position) <= 85) return item;
  }

  contact(id, life = this.#objects.get(id)?.life) {
    const item = this.target(id,life);
    if (!item) return;
    const living = /^object\/(?:creature|mobile)\//.test(item.template);
    const identity = this.#identity(item,living,/droid|bot_/.test(item.template));
    if (!identity) return;
    return { id, ...identity, range:distance(item.position,this.#pose.position),
      conversable:Boolean(item.conditions & 8) && identity.category !== 'Player' };
  }

  // An item the player carries, addressed by the lifetime key shown in the
  // inventory panel. Never resolves objects outside the character's own tree.
  owned(key) {
    const life = Number(key);
    if (!Number.isSafeInteger(life) || life <= 0) return;
    for (const o of this.#objects.values()) {
      if (o.life !== life || !o.present || !o.ready) continue;
      let parent = o.parent, depth = 0;
      while (parent && parent !== '0' && depth++ < 12) {
        if (parent === this.#actor) return o;
        parent = this.#objects.get(parent)?.parent;
      }
      return;
    }
  }

  locationRange(location) {
    return this.#pose ? distance(this.#coords(),location) : Infinity;
  }

  #identity(item, living, robot) {
    const path = item.template;
    if (!item.ready || !/^(?:object\/(?:creature|mobile|tangible|terminal|installation)\/)/.test(path)) return;
    const category = robot ? 'Droid' : path.includes('/player/') ? 'Player' : living ? 'Creature' :
      /terminal|computer/.test(path) ? 'Terminal' : path.includes('/installation/') ? 'Installation' : 'Object';
    const level = living && item.level > 0 && item.level < 1000 ? item.level : undefined;
    const condition = !living && item.durability > 0 && item.damage >= 0 ?
      Math.max(0, item.durability - item.damage) + ' / ' + item.durability : undefined;
    return { ...this.strings.describe(item), category, level, condition,
      location:label(this.#rooms[this.#roomFor(item.parent)]?.name), life:item.life };
  }

  #nearby() {
    const current = this.#rooms[this.#pose.room];
    const visible = new Set(current ? [current.index, ...current.links] : []);
    const list = [];
    for (const o of this.#objects.values()) {
      if (!o.present || o.visible === false || !o.position || typeof o.template !== 'string' || o.id === this.#actor || o.template.includes('/cell/')) continue;
      if (current ? !visible.has(this.#roomFor(o.parent)) : o.parent !== '0') continue;
      const range = distance(o.position, this.#pose.position);
      if (range > 85 || !/^object\/(?:building|mobile|creature|tangible|static|installation|flora|terminal)\//.test(o.template)) continue;
      const living = /^object\/(mobile|creature)\//.test(o.template);
      const robot = /droid|bot_/.test(o.template);
      const model = living ? this.#appearance(o) : this.#assets.object(o.template);
      list.push({ id:o.id, ...this.#identity(o, living, robot), position: o.position, rotation: o.rotation, model,
        sampleAt: living ? o.sampleAt : undefined, speed: o.speed,
        room: living ? this.#roomFor(o.parent) : undefined,
        kind: living ? (robot ? 'robot' : 'actor') : 'prop', range });
    }
    const projected = list.sort((a,b) => a.range-b.range).slice(0,80);
    this.#visible.clear();
    for (const o of projected) if (o.life && o.model) this.#visible.set(o.id, o.life);
    return projected;
  }

  #view(corrected) {
    this.#emit({ ...display(this.#rooms, this.#pose, this.#assets, this.#nearby()),
      player: this.#appearance(this.#objects.get(this.#actor)), inventory:this.#inventory.snapshot(true),
      ...(this.#pose.room===0 && {outdoors:true}),
      world: this.#coords(), corrected, walkable: hasFloor(this.#rooms[this.#pose.room]) });
    this.#changed = false;
  }

  move(data, now = performance.now()) {
    const { forward, right, yaw, run } = data;
    if (![-1,0,1].includes(forward) || ![-1,0,1].includes(right) || !Number.isFinite(yaw) ||
        Math.abs(yaw) > Math.PI*2 || typeof run !== 'boolean') throw new LoginError('direction');
    if (data.inputId != null) {
      if (!Number.isSafeInteger(data.inputId) || data.inputId<=0) throw new LoginError('direction');
      if (data.inputId<=this.#inputId) return;
      this.#inputId=data.inputId;
    }
    if (!forward && !right) {
      // Stops take priority over the normal tick and stand delay. An older
      // HTTP request arriving afterwards must not restart the character.
      this.#input=undefined;
      this.#last=now;
      const parent=this.#cells.get(this.#pose?.room);
      if (!this.#pose || !parent) return;
      this.#pose={...this.#pose,yaw,speed:0,blocked:false};
      const stamp=this.#peer.stamp;
      if (stamp!=null) this.#peer.send(movement(this.#actor,++this.#sequence,stamp,{...this.#pose,parent},0));
      this.#emit({ type:'pose', pose:this.#pose, world:this.#coords() });
      return;
    }
    if (!hasFloor(this.#rooms[this.#pose?.room])) throw new LoginError('noFloor');
    if (this.#peer.stamp == null) throw new LoginError('clock');
    if (this.#initial && (forward || right)) {
      this.#peer.send(stand(this.#actor, this.#number()));
      this.#last = now + 160;
      this.#initial = false;
    }
    this.#input = { forward, right, yaw, run };
    this.#due = now + 440;
    if (this.#last == null || now - this.#last > 180) this.#last = now;
  }

  tick(now) {
    if (!this.#pose) return;
    if (this.#changed && now >= this.#nextNearby) {
      this.#nextNearby = now + 50;
      this.#changed = false;
      this.#emit({ type: 'nearby', objects: this.#nearby(), player: this.#appearance(this.#objects.get(this.#actor)),
        inventory:this.#inventory.snapshot() });
    }
    if (!this.#input || now - this.#last < 95) return;
    const input = now > this.#due ? { ...idle, yaw: this.#pose.yaw } : this.#input;
    const previous = this.#pose;
    const pose = walk(this.#rooms, previous, input, (now - this.#last)/1000);
    this.#last = now;
    if (!input.forward && !input.right) this.#input = undefined;
    if (pose.blocked && previous.blocked && pose.yaw === previous.yaw) return;
    const parent = this.#cells.get(pose.room);
    if (!parent || this.#peer.stamp == null) return;
    this.#peer.send(movement(this.#actor, ++this.#sequence, this.#peer.stamp, { ...pose, parent }, pose.speed));
    this.#pose = pose;
    const actor = this.#objects.get(this.#actor);
    actor.position = pose.position;
    this.#objects.apply({ type:'parent', id:actor.id, parent });
    if (pose.room !== previous.room) this.#view(false);
    else this.#emit({ type: 'pose', pose, world: this.#coords() });
  }
}
