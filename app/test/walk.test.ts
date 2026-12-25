import { describe,it,expect } from 'vitest';
import * as THREE from 'three';
import { Tour, RAD, seatPose } from '../src/walk/navigation';
import { obstacles, pathTo } from '../src/walk/path';
import { animatePanels, opened, togglePanels, cabinetKey, type Panel } from '../src/walk/doors';
import { furnitureModel } from '../src/walk/scene';
import { createPerson } from '../src/walk/person';
import type { Furniture, Room } from '@noahbom/engine';

const room:Room={width:320,depth:300,doors:[]};
const empty={furniture:[]};
const chair:Furniture={id:'chair',kind:'chair',x:20,y:20,width:50,depth:50,rotation:0};
const fridge:Furniture={...chair,id:'fridge',kind:'fridge',width:60,depth:65};

describe('전체 보기에서 걷기',()=>{
  it('실제 cm 축척으로 서고 발이 바닥에 닿는다',()=>{
    const person=createPerson();
    for (const height of [140,172,200]) {
      person.update({x:50,y:90,yaw:0},height,0,.05,false);
      const box = new THREE.Box3().setFromObject(person.root,true);
      expect(box.min.y).toBeCloseTo(0,3);
      expect(box.max.y).toBeCloseTo(height/100,3);
    }
  });
  it('카메라를 돌려도 W는 화면 위를 향하고 걷기 전환 시 위치와 방향을 유지한다',()=>{
    const tour=new Tour(room,empty);
    tour.mode='overview';
    tour.orbit.yaw=Math.PI/2;
    const start={...tour.standing};
    expect(tour.move(1,0,.05,'normal',false)).toBeCloseTo(9);
    expect(tour.standing.x).toBeCloseTo(start.x-9);
    expect(tour.standing.y).toBeCloseTo(start.y);
    const end={...tour.standing};
    tour.walk();
    expect(tour.pose).toEqual(end);
    expect(tour.pose.yaw).toBeCloseTo(Math.PI/2);
  });
  it('가벽을 돌아서 걷고 가구를 통과하지 않는다',()=>{
    const layout={furniture:[{...chair,x:110,y:80,width:100,depth:80}]};
    const space={...room,fixtures:[{id:'wall',name:'가벽',x:10,y:160,width:210,depth:15}]};
    const tour=new Tour(space,layout);
    tour.mode='overview';
    const end={x:140,y:40};
    expect(tour.goTo(end)).toBe('');
    const blocked=obstacles(space,layout);
    let detour=false;
    for (let i=0;i<150 && tour.destination;i++) {
      expect(tour.move(0,0,.04,'normal',false)).toBeLessThanOrEqual(7.201);
      expect(blocked(tour.pose)).toBe(false);
      if(tour.pose.x>=240) detour=true;
    }
    expect(detour).toBe(true);
    expect(tour.pose).toMatchObject(end);
  });
  it('갈 수 없는 목적지는 거절하고 키 입력 시 자동 이동을 중단한다',()=>{
    const space={...room,fixtures:[{id:'wall',name:'가벽',x:0,y:130,width:290,depth:10}]};
    const tour=new Tour(space,empty);
    tour.mode='overview';
    expect(tour.goTo({x:140,y:50})).not.toBe('');
    expect(tour.goTo({x:60,y:240})).toBe('');
    tour.move(1,0,.03,'slow',false);
    expect(tour.destination).toBeUndefined();
  });
  it('배치 전환 때 사람이 겹치면 옆으로 피하고 원래 방으로 돌아오면 복원한다',()=>{
    const tour=new Tour(room,empty);
    tour.teleport({x:50,y:50});
    tour.mode='overview';
    const anchor={...tour.pose}, orbit={...tour.orbit};
    const next={furniture:[fridge]};
    expect(tour.compare(next)).not.toBe('');
    expect(obstacles(room,next)(tour.pose)).toBe(false);
    expect(tour.orbit).toEqual(orbit);
    expect(tour.mode).toBe('overview');
    tour.compare(empty);
    expect(tour.pose).toEqual(anchor);
  });
  it('설 자리가 없으면 사람이 나타나지 않고 이동하지 않는다',()=>{
    const tour=new Tour(room,{furniture:[{...chair,x:0,y:0,width:320,depth:300}]});
    expect(tour.canStand).toBe(false);
    expect(tour.move(1,0,.03,'normal',false)).toBe(0);
    tour.compare(empty);
    expect(tour.canStand).toBe(true);
  });
});

describe('생활 시점과 가구 문',()=>{
  it('가구 방향과 종류에 따라 시선을 정하고 비교해도 같은 자세를 유지한다',()=>{
    expect(seatPose({...chair,rotation:90}).yaw).toBeCloseTo(Math.PI/2);
    expect(seatPose({...chair,kind:'bed'}).pitch).toBeGreaterThan(0);
    expect(seatPose({...chair,kind:'desk'}).pitch).toBeLessThan(0);
    const tour=new Tour(room,{furniture:[chair]});
    expect(tour.sit(chair)).toBe('');
    tour.look(.2,10);
    const seat={...tour.pose};
    expect(seat.pitch).toBeCloseTo(85*RAD);
    tour.compare(empty);
    expect(tour.pose).toEqual(seat);
    expect(tour.move(1,0,.05,'fast',true)).toBe(0);
  });
  it('냉장고 문이 열리면 그 자리를 피해 가고 가구가 막으면 덜 열린다',()=>{
    const panels:Panel[]=[];
    furnitureModel(fridge,'oak',panels);
    const key=cabinetKey(fridge);
    const layout={furniture:[fridge]};
    expect(togglePanels(room,layout,panels,key).angle).toBe(90);
    animatePanels(panels,.1,false);
    expect(panels[0]!.t).toBeGreaterThan(0);
    expect(opened(panels).has(key)).toBe(true);
    const start={x:20,y:190}, end={x:20,y:110};
    expect(pathTo(room,start,end,obstacles(room,layout,panels))).toBeNull();
    togglePanels(room,layout,panels,key);
    animatePanels(panels,.1,true);
    expect(panels[0]!.t).toBe(0);
    expect(pathTo(room,start,end,obstacles(room,layout,panels))).toEqual([end]);
    const blocked=togglePanels(room,{furniture:[fridge,{...chair,y:99}]},panels,key);
    expect(blocked.angle).toBeLessThan(90);
    expect(blocked.message).toContain('의자');
  });
});
