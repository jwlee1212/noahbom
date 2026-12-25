import { allClearances, doorFrontRect, fixtureRect, footprint, polygonsOverlap, rectsOverlap, rectToPolygon,
  type Furniture, type Fixture, type Point, type Room } from '@noahbom/engine';
import { NumberField } from './NumberField';

const templates = [
  { kind:'column', name:'기둥', width:35, depth:35, height:240 },
  { kind:'closet', name:'붙박이장', width:120, depth:60, height:220 },
  { kind:'wall', name:'가벽', width:100, depth:12, height:240 },
  { kind:'fixed', name:'고정 설비', width:60, depth:50, height:90 },
] as const;

export function fixtureError(room: Room, furniture: Furniture[]) {
  const fixtures = room.fixtures ?? [];
  if (!fixtures.length) return;
  const doors = allClearances(room,{furniture:[]});
  for (const [i,f] of fixtures.entries()) {
    const r = fixtureRect(f);
    if (f.x < 0 || f.y < 0 || f.x+f.width>room.width || f.y+f.depth>room.depth) return f.name+' 위치가 방 밖이에요.';
    if (fixtures.slice(i+1).some(o => rectsOverlap(r,fixtureRect(o)))) return '구조물이 서로 겹쳐요. 위치나 크기를 바꿔 주세요.';
    if (furniture.some(o => rectsOverlap(r,footprint(o)))) return f.name+' 위치에 가구가 있어요. 자리를 비워 주세요.';
    if (room.doors.some(d => rectsOverlap(r,doorFrontRect(room,d,0,1))) ||
      doors.some(c => polygonsOverlap(rectToPolygon(r),c.polygon))) return f.name+' 때문에 방문을 다 열 수 없어요. 구조물이나 방문 위치를 확인해 주세요.';
  }
}

export function fitFixture(room: Room, f: Fixture): Fixture {
  const width = Math.min(f.width,room.width), depth = Math.min(f.depth,room.depth);
  return {...f, width, depth, x:Math.max(0,Math.min(room.width-width,Math.round(f.x))),
    y:Math.max(0,Math.min(room.depth-depth,Math.round(f.y)))};
}

export function pickFixture(room: Room, at: Point, selected: number, choose: (i: number) => void, set: (r: Room) => void) {
  const list = room.fixtures ?? [];
  const hit = list.findIndex(f => at.x>=f.x && at.x<=f.x+f.width && at.y>=f.y && at.y<=f.y+f.depth);
  if (hit>=0) { choose(hit); return; }
  if (!list[selected]) return;
  set({...room,fixtures:list.map((f,i) => i !== selected ? f : fitFixture(room,{...f,x:at.x-f.width/2,y:at.y-f.depth/2}))});
}

export function Fixtures({ room, furniture, selected, choose, set }: {
  room: Room; furniture: Furniture[]; selected: number; choose: (i: number) => void; set: (room: Room) => void;
}) {
  const list = room.fixtures ?? [];
  const f = list[selected];
  const update = (patch: Partial<Fixture>) => set({...room,fixtures:list.map((item,i) => i===selected ? fitFixture(room,{...item,...patch}) : item)});
  const add = (preset: typeof templates[number]) => {
    const fresh = {...preset,id:'fx-'+Date.now().toString(36),x:0,y:0};
    // Prefer a clear wall or corner. Retain an editable draft even in a crowded room.
    const xs = [0,room.width-fresh.width], ys = [0,room.depth-fresh.depth];
    for (const o of [...list.map(fixtureRect),...furniture.map(footprint),...room.doors.map(d=>doorFrontRect(room,d,0,d.length))]) {
      xs.push(o.x+o.w,o.x-fresh.width); ys.push(o.y+o.h,o.y-fresh.depth);
    }
    let candidate: Fixture = fresh;
    const blocked = [...list.map(fixtureRect), ...furniture.map(footprint)];
    const empty = { ...room, fixtures: [] };
    outer: for (const x of new Set(xs)) for (const y of new Set(ys)) {
      const item = fitFixture(room,{...fresh,x,y});
      if (blocked.some(b => rectsOverlap(b,fixtureRect(item)))) continue;
      if (!fixtureError({...empty,fixtures:[item]},[])) { candidate=item; break outer; }
    }
    choose(list.length);
    set({...room,fixtures:[...list,candidate]});
  };
  return <>
    <div className="fixture-add">{templates.map(t => <button key={t.kind} type="button" className="btn" onClick={() => add(t)}>+ {t.name}</button>)}</div>
    <p className="help">고정 구조물은 모든 배치에 남고 추천할 때도 움직이지 않아요. 붙박이장은 본체만 반영해요.</p>
    {!!list.length && <div className="wall-list">{list.map((o,i) =>
      <button type="button" key={o.id} aria-pressed={i===selected} onClick={() => choose(i)}>{o.name} {i+1}</button>)}</div>}
    {f && <div className="wall-item" key={f.id}>
      <input aria-label="구조물 이름" className="text" maxLength={20} value={f.name}
        onChange={e => update({name:e.target.value})} onBlur={() => { if (!f.name.trim()) update({name:'고정 구조물'}); }}/>
      <div className="wall-fields">
        <NumberField label="가로" min={5} max={room.width} value={f.width} onChange={width => update({width})}/>
        <NumberField label="세로" min={5} max={room.depth} value={f.depth} onChange={depth => update({depth})}/>
        <NumberField label="높이" min={5} max={240} value={f.height ?? 220} onChange={height => update({height})}/>
      </div>
      <div className="wall-fields">
        <NumberField label="왼쪽 벽에서" max={room.width-f.width} value={f.x} onChange={x => update({x})}/>
        <NumberField label="위쪽 벽에서" max={room.depth-f.depth} value={f.y} onChange={y => update({y})}/>
      </div>
      <div className="item-head">
        <button className="btn" type="button" onClick={() => update({width:f.depth,depth:f.width})} disabled={f.depth>room.width || f.width>room.depth}>90° 돌리기</button>
        <button className="link" type="button" onClick={() => {
          choose(Math.max(0,selected-1)); set({...room,fixtures:list.filter(o => o.id!==f.id)});
        }}>구조물 삭제</button>
      </div>
    </div>}
  </>;
}
