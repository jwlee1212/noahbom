import { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
import { largestFreeRect } from './freeFloor.js';
import {
  backContact, doorClearance, doorFrontRect, footprint, furnitureClearances, furnitureName, spanOverlapLength,
} from './furniture.js';
import { EPS, polygonBounds, polygonDistance, polygonOutsideRect, polygonsOverlap, rectToPolygon, rectsOverlap } from './geometry.js';
import { withJosa } from './korean.js';
import { analyzePassage } from './passage.js';
import type {
  Clearance, ClearanceKind, Evaluation, Fixture, Furniture, Issue, IssueType, Layout, PlacementCheck, Polygon, Rect, Room,
} from './types.js';

/** 창 앞 이 깊이(cm) 안에 높은 가구가 있으면 창을 가린다고 본다. */
const WINDOW_DEPTH = 30;

export function fixtureRect(fx: Fixture): Rect {
  return { x: fx.x, y: fx.y, w: fx.width, h: fx.depth };
}

/**
 * 놓을 수 없는 배치인지(즉시 거절할 문제). 방 밖으로 나가거나 다른 가구·고정 요소와 몸체가 겹치면 안 된다.
 * 동작 공간 겹침은 여기서 막지 않고 evaluate()가 불편으로 알려 준다.
 */
export function checkPlacement(room: Room, layout: Layout, f: Furniture): PlacementCheck {
  const fp = footprint(f);
  const problems: PlacementCheck['problems'] = [];
  if (fp.x < -EPS || fp.y < -EPS || fp.x + fp.w > room.width + EPS || fp.y + fp.h > room.depth + EPS) {
    problems.push({ problem: 'outsideRoom' });
  }
  for (const o of layout.furniture) {
    if (o.id !== f.id && rectsOverlap(fp, footprint(o))) problems.push({ problem: 'overlapsFurniture', otherId: o.id });
  }
  for (const fx of room.fixtures ?? []) {
    if (rectsOverlap(fp, fixtureRect(fx))) problems.push({ problem: 'overlapsFixture', otherId: fx.id });
  }
  return { ok: problems.length === 0, problems };
}

interface Body {
  id: string;
  name: string;
  rect: Rect;
  poly: Polygon;
  furniture?: Furniture;
}

function bodiesOf(room: Room, layout: Layout): Body[] {
  return [
    ...layout.furniture.map(f => {
      const rect = footprint(f);
      return { id: f.id, name: furnitureName(f), rect, poly: rectToPolygon(rect), furniture: f };
    }),
    ...(room.fixtures ?? []).map(fx => {
      const rect = fixtureRect(fx);
      return { id: fx.id, name: fx.name, rect, poly: rectToPolygon(rect) };
    }),
  ];
}

/** 배치 안의 모든 동작 공간(가구 + 안으로 열리는 방문). 화면에 그릴 때도 쓴다. */
export function allClearances(room: Room, layout: Layout, c: Criteria = DEFAULT_CRITERIA): Clearance[] {
  const out = layout.furniture.flatMap(f => furnitureClearances(f, c));
  for (const d of room.doors) {
    const cl = doorClearance(room, d, c);
    if (cl) out.push(cl);
  }
  return out;
}

function clearanceLabel(cl: Clearance, owner: string): string {
  switch (cl.kind) {
    case 'chair': return `${owner} 의자 빼는 자리`;
    case 'wardrobeDoor': return `${owner} 문 여는 자리`;
    case 'wardrobeFront': return `${owner} 앞 공간`;
    case 'roomDoor': return '방문 여는 자리';
  }
}

function hitMessage(cl: Clearance, owner: string, other: string | null): string {
  switch (cl.kind) {
    case 'chair':
      return other ? `${owner} 의자를 빼면 ${withJosa(other, '과/와')} 닿아요` : `${owner} 의자를 빼면 벽에 닿아요`;
    case 'wardrobeDoor':
      return `${owner} 문이 ${other ? `${other}에` : '벽에'} 걸려 끝까지 안 열려요`;
    case 'wardrobeFront':
      return `${owner} 앞 공간이 ${other ? `${other}에` : '벽에'} 막혀요`;
    case 'roomDoor':
      return `방문이 ${other ? `${other}에` : '벽에'} 걸려요`;
  }
}

function clearanceMeasure(cl: Clearance, owner: string, other: string): string[] {
  switch (cl.kind) {
    case 'chair': return [`${owner} 깊이`, `${owner}에서 ${other}까지 거리`];
    case 'wardrobeDoor': return [`${owner} 문짝 폭`, `${owner}에서 ${other}까지 거리`];
    case 'wardrobeFront': return [`${owner} 깊이`, `${owner}에서 ${other}까지 거리`];
    case 'roomDoor': return ['방문 폭', `방문에서 ${other}까지 거리`];
  }
}

function gapText(gap: number): string {
  return gap < 1 ? '1cm도 안 돼요' : `${Math.round(gap)}cm예요`;
}

/** 두 사각형이 gap 이상 떨어져 있으면 true(겹침·빠듯함 검사를 건너뛴다). */
function farApart(a: Rect, b: Rect, gap: number): boolean {
  return a.x - (b.x + b.w) >= gap || b.x - (a.x + a.w) >= gap || a.y - (b.y + b.h) >= gap || b.y - (a.y + a.h) >= gap;
}

/** 겹침 문장에서 앞에 올 동작 공간 순서. */
const KIND_ORDER: ClearanceKind[] = ['chair', 'wardrobeFront', 'wardrobeDoor', 'roomDoor'];

const TYPE_ORDER: IssueType[] = ['clearance', 'passage', 'blockedWall', 'window', 'tight'];

/**
 * 배치 하나를 판정한다. 결과 문장은 해요체이고 기준값(60cm 등)을 드러내지 않는다.
 */
export function evaluate(room: Room, layout: Layout, c: Criteria = DEFAULT_CRITERIA): Evaluation {
  const issues = new Map<string, Issue>();
  const add = (i: Issue): void => { if (!issues.has(i.key)) issues.set(i.key, i); };
  const roomRect: Rect = { x: 0, y: 0, w: room.width, h: room.depth };

  const bodies = bodiesOf(room, layout);
  const names = new Map<string, string>(bodies.map(b => [b.id, b.name]));
  for (const d of room.doors) names.set(d.id, '방문');
  const clearances = allClearances(room, layout, c);

  const clBox = clearances.map(cl => polygonBounds(cl.polygon));

  // 1) 동작 공간 ↔ 가구·고정 요소 몸체, 벽
  clearances.forEach((cl, ci) => {
    const owner = names.get(cl.ownerId) ?? '';
    for (const b of bodies) {
      if (b.id === cl.ownerId) continue;
      if (farApart(clBox[ci]!, b.rect, c.tightGap)) continue;
      if (polygonsOverlap(cl.polygon, b.poly)) {
        add({
          key: `clearance:${cl.kind}:${cl.ownerId}:${b.id}`, type: 'clearance', severity: 'conflict',
          ids: [cl.ownerId, b.id], message: hitMessage(cl, owner, b.name),
        });
      } else {
        const gap = polygonDistance(cl.polygon, b.poly);
        if (gap > EPS && gap < c.tightGap) {
          add({
            key: `tight:${cl.kind}:${cl.ownerId}:${b.id}`, type: 'tight', severity: 'warning', ids: [cl.ownerId, b.id],
            message: `${withJosa(clearanceLabel(cl, owner), '과/와')} ${b.name} 사이 여유가 ${gapText(gap)}. 실측을 다시 확인해 보세요`,
            gap, measure: clearanceMeasure(cl, owner, b.name),
          });
        }
      }
    }
    if (polygonOutsideRect(cl.polygon, roomRect)) {
      add({
        key: `clearance:${cl.kind}:${cl.ownerId}:wall`, type: 'clearance', severity: 'conflict',
        ids: [cl.ownerId], message: hitMessage(cl, owner, null),
      });
    }
  });

  // 2) 동작 공간끼리 (예: 의자 빼는 자리 ↔ 옷장 문 여는 자리)
  for (let i = 0; i < clearances.length; i++) {
    for (let j = i + 1; j < clearances.length; j++) {
      let a = clearances[i]!, b = clearances[j]!;
      if (a.ownerId === b.ownerId || farApart(clBox[i]!, clBox[j]!, EPS) || !polygonsOverlap(a.polygon, b.polygon)) continue;
      if (KIND_ORDER.indexOf(a.kind) > KIND_ORDER.indexOf(b.kind)) [a, b] = [b, a];
      const tagA = `${a.kind}:${a.ownerId}`, tagB = `${b.kind}:${b.ownerId}`;
      const la = clearanceLabel(a, names.get(a.ownerId) ?? ''), lb = clearanceLabel(b, names.get(b.ownerId) ?? '');
      add({
        key: `clearance-pair:${[tagA, tagB].sort().join('|')}`, type: 'clearance', severity: 'conflict',
        ids: [a.ownerId, b.ownerId], message: `${withJosa(la, '과/와')} ${withJosa(lb, '이/가')} 겹쳐요`,
      });
    }
  }

  // 3) 몸체끼리 빠듯함 (가구가 하나라도 끼어 있을 때)
  for (let i = 0; i < bodies.length; i++) {
    for (let j = i + 1; j < bodies.length; j++) {
      const a = bodies[i]!, b = bodies[j]!;
      if (!a.furniture && !b.furniture) continue;
      if (farApart(a.rect, b.rect, c.tightGap)) continue;
      const gap = polygonDistance(a.poly, b.poly);
      if (gap > EPS && gap < c.tightGap) {
        const ids = [a.id, b.id].sort();
        add({
          key: `tight:${ids.join('|')}`, type: 'tight', severity: 'warning', ids,
          message: `${withJosa(a.name, '과/와')} ${b.name} 사이 여유가 ${gapText(gap)}. 실측을 다시 확인해 보세요`,
          gap, measure: [`${a.name} 폭과 깊이`, `${b.name} 폭과 깊이`, `${withJosa(a.name, '과/와')} ${b.name} 사이 거리`],
        });
      }
    }
  }

  // 4) 창문, 못 쓰는 벽
  for (const f of layout.furniture) {
    const name = furnitureName(f);
    const fp = footprint(f);
    if (c.tallKinds.includes(f.kind)) {
      (room.windows ?? []).forEach((w, i) => {
        if (rectsOverlap(fp, doorFrontRect(room, w, 0, WINDOW_DEPTH))) {
          add({
            key: `window:${f.id}:${i}`, type: 'window', severity: 'warning', ids: [f.id],
            message: `${withJosa(name, '이/가')} 창문을 가려요`,
          });
        }
      });
    }
    const back = backContact(room, f, c.wallContact);
    if (back) {
      (room.blockedWalls ?? []).forEach((bw, i) => {
        if (spanOverlapLength(bw, back.wall, back.from, back.to) > EPS) {
          add({
            key: `blockedWall:${f.id}:${i}`, type: 'blockedWall', severity: 'conflict', ids: [f.id],
            message: `${withJosa(name, '이/가')} 못 쓰는 벽 구간에 붙어 있어요`,
          });
        }
      });
    }
  }

  // 5) 통로
  const passage = analyzePassage(room, layout, c);
  for (const p of passage.perFurniture) {
    const name = names.get(p.id) ?? '';
    if (p.width === null) {
      add({ key: `passage:${p.id}`, type: 'passage', severity: 'conflict', ids: [p.id], message: `문에서 ${name} 앞까지 가는 길이 막혀요` });
    } else if (p.width < c.passageWidth) {
      add({ key: `passage:${p.id}`, type: 'passage', severity: 'conflict', ids: [p.id], message: `${name} 앞까지 지나갈 길이 좁아요` });
    }
  }

  const occupied = [...layout.furniture.map(footprint), ...(room.fixtures ?? []).map(fixtureRect)];
  const sorted = [...issues.values()].sort((a, b) =>
    (a.severity === b.severity ? 0 : a.severity === 'conflict' ? -1 : 1)
    || TYPE_ORDER.indexOf(a.type) - TYPE_ORDER.indexOf(b.type));

  return { issues: sorted, passageWidth: passage.width, freeFloor: largestFreeRect(room, occupied, c.gridCell) };
}
