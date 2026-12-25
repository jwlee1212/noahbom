import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import type { Point } from '@noahbom/engine';

// Local centimetres, standing 172 cm tall. The figure faces -Z, just like the walk camera.
export function createPerson() {
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const skin = 0xf1b58a, hair = 0x422e26, jacket = 0xffac32, trim = 0xd87b1a;
  const jeans = 0x265369, white = 0xfff7e6;
  const materials = new Map<number,THREE.MeshStandardMaterial>();
  const sphere = new THREE.SphereGeometry(1,16,12);
  function part(parent: THREE.Group, color: number, x:number,y:number,z:number,
    width:number,height:number,depth:number, radius?:number) {
    if (!materials.has(color)) materials.set(color,new THREE.MeshStandardMaterial({color,roughness:.86}));
    const geo = radius ? new RoundedBoxGeometry(width,height,depth,2,radius) : sphere;
    const mesh = new THREE.Mesh(geo,materials.get(color));
    if (!radius) mesh.scale.set(width/2,height/2,depth/2);
    mesh.position.set(x,y,z);
    mesh.castShadow = mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  }
  function joint(parent:THREE.Group,x:number,y:number,z=0) {
    const node = new THREE.Group();
    node.position.set(x,y,z);
    parent.add(node);
    return node;
  }
  // Hip at 86, eye line at 160. Rounded jacket with a raised hood and ribbed hem.
  part(body,jeans,0,3,0,30,17,20,7);
  const torso = joint(body,0,6);
  part(torso,jacket,0,23,0,34,46,23,9);
  part(torso,trim,0,3,0,32,5,22,2);
  part(torso,trim,0,17,-11,20,9,2,1);
  part(torso,trim,0,40,9,30,22,13);
  part(torso,jacket,0,44,9,29,14,14);
  part(torso,skin,0,48,0,12,14,12);
  const head = joint(torso,0,66,-1);
  part(head,skin,0,-1,-1,21,23,21,9);
  part(head,hair,0,5,1,23,18,23,8);
  part(head,hair,0,6,-8,22,9,11).rotation.z = .18;
  part(head,hair,0,-1,6,21,18,13,6);
  for (const side of [-1,1]) {
    part(head,skin,side*10,-2,0,4,6,4);
    part(head,hair,side*4,1,-11.4,2,2.9,1.4);
    part(torso,white,side*3,37,-11,1.3,10,1.3,.5);
  }
  const limbs = [-1,1].map(side => {
    const hip = joint(body,side*8,0);
    const knee = joint(hip,0,-40);
    const foot = joint(knee,0,-40);
    part(hip,jeans,0,-18,0,14,48,16,6);
    part(knee,jeans,0,-17,0,12,43,13,5);
    part(foot,white,0,-.5,-4,13,10,24,4);
    part(foot,0xe0d5ba,0,-5,-4,13.4,2,24.5,1);
    part(foot,0x36796b,0,1,5,12,5,5,2);
    const shoulder = joint(torso,side*18,39);
    const elbow = joint(shoulder,0,-27);
    part(shoulder,jacket,0,-11,0,12,36,15,6);
    part(elbow,jacket,0,-10,0,11,29,12,5);
    part(elbow,trim,0,-23,0,10,5,11,2);
    part(elbow,skin,0,-29,-1,9,13,10);
    return {side, hip,knee,foot,shoulder,elbow};
  });

  const ring = new THREE.Mesh(new THREE.RingGeometry(20,22,48),
    new THREE.MeshBasicMaterial({color:0xfff7cd,transparent:true,opacity:.9,depthWrite:false}));
  ring.rotation.x = -Math.PI/2;
  ring.position.y = .8;
  root.add(ring);
  const contact = new THREE.Mesh(new THREE.CircleGeometry(20,40),
    new THREE.MeshBasicMaterial({color:0x432505,transparent:true,opacity:.18,depthWrite:false}));
  contact.rotation.x = -Math.PI/2;
  contact.position.y = .7;
  root.add(contact);
  let phase = 0, motion = 0;
  function update(pose: Point & {yaw:number}, height:number, travelled:number, dt:number, reduce:boolean) {
    root.position.set(pose.x/100,0,pose.y/100);
    const scale = height/172;
    root.scale.setScalar(.01*scale);
    ring.scale.setScalar(1/scale);
    const turn = pose.yaw - root.rotation.y;
    root.rotation.y += Math.atan2(Math.sin(turn),Math.cos(turn)) *
      (reduce || !root.visible || !travelled ? 1 : Math.min(1,dt*20));
    motion = reduce ? 0 : THREE.MathUtils.damp(motion,travelled>0 ? 1 : 0,24,dt);
    // One cycle per 120 cm walked at reference scale. Solve the two leg angles
    // for planted and swinging feet, keeping the sole parallel to the floor.
    phase = (phase + travelled/(120*scale)) % 1;
    const wave = Math.sin(2*Math.PI*phase);
    const heightAtHip = 80 - motion*(.5 + 5.5*(1-wave*wave));
    body.position.set(wave*1.5*motion,6+heightAtHip,0);
    torso.rotation.y = .1*Math.cos(phase*2*Math.PI)*motion;
    for (const {side,hip,knee,foot,shoulder,elbow} of limbs) {
      const t = (phase + (side>0 ? .5 : 0)) % 1;
      const swing = Math.max(0,2*t-1);
      const stride = motion * (t < .5 ? 30-120*t : -30*Math.cos(swing*Math.PI));
      const down = heightAtHip - motion*13*Math.sin(swing*Math.PI);
      const bend = Math.acos(Math.min(1,Math.hypot(stride,down)/80));
      hip.rotation.x = Math.atan2(stride,down)+bend;
      knee.rotation.x = -2*bend;
      foot.rotation.x = -hip.rotation.x-knee.rotation.x;
      shoulder.rotation.x = -stride*.012-.08;
      elbow.rotation.x = .17 + motion*.19;
    }
  }
  return {root, update};
}
