import { describe, expect, it } from 'vitest';
import {
  actionsOf, checkPlacement, DEFAULT_CRITERIA, evaluate, furnitureHeight, LayoutSession, recommend,
  stageFurniture, type Furniture, type Room,
} from '../src/index.js';

const room: Room = {
  width: 320, depth: 300,
  doors: [{ id:'d', wall:'top', offset:0, length:80, hinge:'start', swing:'in' }],
  fixtures: [{ id:'column', kind:'column', name:'기둥', x:0, y:265, width:35, depth:35, height:240 }],
  interior: { wallpaper:'sage', flooring:'birch', light:'sunset', brightness:45 },
};
const cupboard: Furniture = {
  id:'box', kind:'custom', name:'원목 수납함', width:60, depth:40, height:112,
  rotation:0, x:120, y:0, tone:'walnut', doorType:'hinged', owned:true,
};
const desk: Furniture = { id:'desk', kind:'desk', width:100, depth:60, x:220, y:0, rotation:0 };

describe('내 방 등록과 보존', () => {
  it('기존 배치를 보존하고 묶음 단위로 되돌리고 다시 적용한다', () => {
    const s = new LayoutSession(room, { furniture:[desk] });
    const {placed,missing,layout} = stageFurniture(room,s.working,[
      cupboard, {...cupboard,id:'other'}, {...desk,id:'chair',kind:'chair',width:45,depth:48},
    ]);
    expect(missing).toHaveLength(0);
    expect(placed.every(f => checkPlacement(room,layout,f).ok)).toBe(true);
    expect(s.apply({type:'addMany', furniture:placed}).ok).toBe(true);
    expect(s.working.furniture).toHaveLength(4);
    expect(s.undo()).toBe(true);
    expect(s.working.furniture).toEqual([desk]);
    expect(s.redo()).toBe(true);
    const saved = LayoutSession.fromSnapshot(JSON.parse(JSON.stringify(s.snapshot())));
    expect(saved.working.furniture.find(f => f.id === 'box')).toMatchObject({name:cupboard.name, height:112, tone:'walnut',doorType:'hinged'});
    expect(saved.room).toEqual(room);
    expect(saved.original.furniture).toEqual([desk]);
  });
  it('같은 자리나 중복된 ID가 섞여 있으면 전체를 취소한다', () => {
    const s = new LayoutSession(room, {furniture:[]});
    for (const other of [{...cupboard, id:'duplicate'}, {...desk, id:'box'}, {...desk, x:0,y:240}]) {
      expect(s.apply({type:'addMany', furniture:[cupboard,other]}).ok).toBe(false);
      expect(s.working.furniture).toHaveLength(0);
      expect(s.undo()).toBe(false);
    }
  });
  it('긴 가구는 돌려 보고 놓을 곳이 없는 가구는 따로 알려 준다', () => {
    const long = {...desk,width:270};
    const large = {...cupboard,width:400,depth:400};
    const result = stageFurniture({width:200,depth:300,doors:[]},{furniture:[]},[long,large]);
    expect(result.missing).toEqual([large]);
    expect(result.placed[0]?.rotation).toBe(90);
  });
  it('사용자 가구의 높이와 문 설정을 수정하면 창문과 문 검사도 바뀐다', () => {
    const s = new LayoutSession({...room,windows:[{wall:'top',offset:120,length:80,sill:90}]},{furniture:[cupboard]});
    const doorCount = () => actionsOf(room,s.working,DEFAULT_CRITERIA).filter(a=>a.kind==='wardrobeDoor').length;
    expect(doorCount()).toBe(1);
    expect(s.evaluate().issues.some(i=>i.type==='window')).toBe(true);
    s.apply({type:'customize',id:'box',name:'낮은 서랍',height:50,hinged:false});
    expect(doorCount()).toBe(0);
    expect(s.evaluate().issues.some(i=>i.type==='window')).toBe(false);
    s.undo();
    expect(doorCount()).toBe(1);
    const fridge = {...desk,kind:'fridge' as const,width:60};
    expect(furnitureHeight(fridge)).toBe(175);
    expect(actionsOf(room,{furniture:[fridge]},DEFAULT_CRITERIA).some(a=>a.kind==='wardrobeDoor')).toBe(true);
  });
  it('방 설정 변경 후 추천안도 기둥을 피하고 가구 속성을 유지한다', () => {
    const s = new LayoutSession({...room,fixtures:[],interior:undefined},{furniture:[]});
    s.updateWalls(room);
    expect(s.room.interior).toEqual(room.interior);
    expect(s.room.fixtures).toEqual(room.fixtures);
    const result = recommend({room:s.room,priority:'passage',items:[
      {id:'box',kind:'custom',name:cupboard.name,height:112,sizes:[{width:60,depth:40,doorType:'hinged'}]},
      {id:'piano',kind:'piano',sizes:[{width:135,depth:40}]},
    ]});
    expect(result.options.length).toBeGreaterThan(0);
    for(const {layout} of result.options) {
      expect(layout.furniture.find(f=>f.id==='box')).toMatchObject({height:112,name:cupboard.name,doorType:'hinged'});
      expect(layout.furniture.every(f=>checkPlacement(room,layout,f).ok)).toBe(true);
      expect(evaluate(room,layout).issues.some(i=>i.type==='collision')).toBe(false);
    }
  });
});
