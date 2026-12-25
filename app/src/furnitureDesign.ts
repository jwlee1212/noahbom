import { HEIGHTS } from '@noahbom/engine';
import type { Furniture, FurnitureKind, FurnitureTone } from '@noahbom/engine';

export const TONES = {
  cream: { name: '크림', wood: '#e3cea8', dark: '#ad8f6b', fabric: '#f4eada', accent: '#d5aa77' },
  sage: { name: '세이지', wood: '#9caf8c', dark: '#577a67', fabric: '#b9d1ae', accent: '#608a76' },
  peach: { name: '살구', wood: '#e4a483', dark: '#ac6955', fabric: '#f4bea6', accent: '#cd785c' },
  walnut: { name: '월넛', wood: '#966546', dark: '#634333', fabric: '#b99882', accent: '#765140' },
} as const;
const oak = { wood: '#e4ae71', dark: '#99613c', fabric: '#94b9ac', accent: '#598c83' };
export type Materials = typeof oak;
export type ExtraKind = Exclude<FurnitureKind, 'bed' | 'desk' | 'wardrobe'>;
export function isExtra(kind: FurnitureKind): kind is ExtraKind {
  return kind !== 'bed' && kind !== 'desk' && kind !== 'wardrobe';
}

// Local cm, measured from the rear left corner. The tray, floor plan and walk share these parts.
export interface Part {
  x: number; z: number; y: number;
  w: number; d: number; h: number;
  color: string; radius: number;
}

export function partsFor(f: Pick<Furniture, 'width' | 'depth' | 'tone' | 'height' | 'doorType'> & { kind: ExtraKind }, base = oak): Part[] {
  const { width: W, depth: D, kind } = f;
  const { wood, dark, fabric, accent } = f.tone && TONES[f.tone] || base;
  const parts: Part[] = [];
  const block = (x: number, z: number, y: number, w: number, d: number, h: number, color: string, radius = 0) => {
    parts.push({ x, z, y, w, d, h, color, radius });
  };
  const legs = (height: number, size = 4) => {
    for (const z of [3, D-3-size]) for (const x of [3, W-3-size]) block(x, z, 0, size, size, height, dark);
  };
  const books = ['#c8664c', '#719794', '#ffe7b4', '#5d7596', '#d49747'];
  const H = f.height ?? HEIGHTS[kind];
  const enamel = f.tone ? wood : '#e9eae7';
  // These pieces scale with the actual footprint, including narrow custom sizes.
  const upright = (x: number, y: number, w: number, h: number, color: string, z = D - 2) =>
    block(x, z, y, w, 1, h, color);
  switch (kind) {
    case 'fridge':
    case 'custom': {
      const fridge = kind === 'fridge';
      const finish = fridge ? enamel : wood;
      block(0, 0, 0, W, D - 2, H, finish, 1);
      if (fridge || f.doorType) {
        const panels = W > 60 ? 2 : 1;
        for (let i = 0; i < panels; i++) {
          const w = W / panels;
          upright(i*w, 0, w-.5, H, finish);
          upright(i*w + (i ? w*.09 : w*.87), H*.42, Math.min(2,w*.08), H*.22, '#455559', D-1);
        }
        if (fridge) upright(0, H*.32, W, 1, '#64747b', D-1);
      } else block(0,D-2,0,W,2,H,dark);
      break;
    }
    case 'dresser':
      block(0,0,0,W,D-2,H,dark);
      for (let i=0; i<4; i++) {
        upright(1,i*H/4+1,W-2,H/4-1,wood);
        upright(W*.36,i*H/4+H/8,W*.28,2,'#ffdb91',D-1);
      }
      block(0,0,H-3,W,D,3,wood);
      break;
    case 'mirror':
    case 'vanity': {
      const vanity = kind === 'vanity', base = vanity ? 74 : 6;
      if (vanity) { legs(62); block(0,0,62,W,D,12,wood,2); }
      else block(0,0,0,W,D,base,dark);
      block(0,0,base,W,4,H-base,wood,2);
      block(3,4,base+3,W-6,1,H-base-6,'#bddbe3');
      block(W*.18,5,base+(H-base)*.17,W*.09,1,(H-base)*.67,'#e4f4f3');
      if (vanity) for (let i=0; i<3; i++) block(W*.66+i*W*.09,D*.52,base,W*.07,D*.16,9+i*3,books[i]!,1);
      break;
    }
    case 'hanger':
    case 'dryer': {
      const hanging = kind === 'hanger';
      for (const x of [1,W-4]) {
        block(x,0,0,3,D,4,dark);
        block(x,D/2-2,3,3,4,H-5,accent);
      }
      if (hanging) {
        block(0,D/2-2,H-4,W,4,4,dark);
        for (let i=0;i<6;i++) {
          const x = W*(.12+i*.125), length = H*(.43+(i%3)*.09);
          block(x,D*.46,H-14,2,2,12,dark);
          block(x-W*.04,D*.1,H-14-length,W*.105,D*.8,length,books[i%5]!,2);
        }
      } else {
        for (const x of [1,W-4]) block(x,0,H-5,3,D,3,dark);
        for (let i=0;i<6;i++) block(0,i*(D-2)/5,H-2,W,2,2,wood);
      }
      break;
    }
    case 'cart':
      for (const z of [0,D-3]) for (const x of [0,W-3]) block(x,z,0,3,3,H,dark);
      for (const y of [6,H/2,H-5]) block(0,0,y,W,D,5,wood,2);
      block(W*.12,D*.2,H/2+5,W*.46,D*.6,18,fabric,2);
      break;
    case 'washer':
      block(0,0,0,W,D-2,H,enamel,2);
      upright(0,H*.79,W,H*.14,'#516469');
      upright(W*.12,H*.13,W*.76,H*.57,'#344951');
      upright(W*.2,H*.19,W*.6,H*.45,'#89abb6',D-1);
      upright(W*.75,H*.83,W*.15,4,'#c6eee5',D-1);
      break;
    case 'purifier':
      block(0,0,0,W,D,H-4,enamel,4);
      block(2,2,H-4,W-4,D-4,4,'#476060',2);
      for(let i=1;i<6;i++) block(3,(D-2)*i/6,H-.8,W-6,1,.8,enamel);
      block(W*.4,D-1,H*.72,W*.2,1,2,'#41b69b');
      break;
    case 'piano':
      for (const x of [1,W-5]) block(x,0,0,4,D,H-12,dark);
      block(0,0,H-12,W,D,8,dark);
      block(0,0,H-4,W,D*.42,4,accent);
      for (let i=0;i<21;i++) {
        const key = (W-6)/21;
        block(3+i*key,D*.42,H-4,key-.2,D*.58,2,'#fff9ea');
        if (![2,6].includes(i%7)) block(3+(i+.75)*key,D*.42,H-2,key*.5,D*.34,2,'#2a3540');
      }
      break;
    case 'dining':
    case 'bench':
      legs(H-6);
      block(0,0,H-6,W,D,6,kind==='bench'?fabric:wood,2);
      break;
    case 'sofa': {
      const arm = Math.min(14, W * .13);
      const back = Math.min(18, D * .25);
      const n = W < 110 ? 1 : W < 185 ? 2 : 3;
      const width = (W - 2 * arm) / n;
      legs(10, 6);
      block(0, 0, 10, W, D, 18, accent, 5);
      block(0, 0, 28, W, back, 45, accent, 6);
      for (let i = 0; i < n; i++) {
        block(arm + i*width, back*.48, 40, width-.6, back, 40, fabric, 7);
        block(arm + i*width, back, 28, width-.6, D-back, 14, fabric, 5);
      }
      for (const x of [0,W-arm]) block(x, 0, 27, arm, D, 32, accent, 5);
      const pillow = Math.min(27, width * .55);
      block(arm+2, back*1.5, 42, pillow, Math.min(12,D*.3), pillow, '#ffdfa0', 6);
      break;
    }
    case 'table':
      legs(32);
      block(0, 0, 32, W, D, 5, wood, 2);
      block(W*.19, D*.28, 37, W*.29, D*.48, 3, '#628f88');
      block(W*.21, D*.26, 40, W*.26, D*.45, 1, '#fff3d6');
      block(W*.69, D*.38, 37, 9, 9, 9, '#d07758', 3);
      break;
    case 'tvstand':
      legs(9);
      block(0, 0, 9, W, D-2, 32, dark);
      for (const x of [0,W*.69]) block(x, D-2, 10, W*.31, 2, 30, wood);
      block(W*.32, D-2, 10, W*.36, 2, 30, '#594035');
      block(W*.32, D-2, 24, W*.36, 2, 2, wood);
      block(W*.39, D-2, 26, W*.22, 2, 5, '#263e43');
      block(0, 0, 41, W, D, 4, wood);
      block(W*.31, D*.24, 45, W*.38, D*.4, 2, '#414858');
      block(W*.46, D*.36, 47, W*.08, 4, 8, '#373744');
      block(W*.09, D*.32, 55, W*.82, 4, W*.46, '#303f47', 1);
      block(W*.11, D*.32+4, 55+W*.02, W*.78, .5, W*.42, '#627d88');
      break;
    case 'bookshelf': {
      const rows = 5;
      block(0, 0, 0, W, 2, 175, dark);
      block(0, 0, 0, 3, D, 175, wood);
      for (let i=0; i<rows; i++) {
        block(0, 0, i*35, W, D, 3, wood);
        const count = Math.min(7, Math.floor((W-8)/5));
        for (let j=0; j<count; j++) {
          block(i%2 ? W-4-(j+1)*5 : 4+j*5, D*.3, i*35+3, 4.6, D*.64, 21+(j*7+i*3)%10, books[(i+j)%books.length]!);
        }
      }
      block(W-3, 0, 0, 3, D, 175, wood);
      block(0, 0, 175, W, D, 3, wood);
      break;
    }
    case 'nightstand':
      legs(9);
      block(0, 0, 9, W, D-2, 37, dark);
      for (const y of [10,28]) {
        block(1, D-2, y, W-2, 1, 17, wood);
        block(W*.37, D-1, y+8, W*.26, 1, 2, '#fce1a1');
      }
      block(0, 0, 46, W, D, 3, wood);
      block(W*.31, D*.24, 49, W*.38, D*.38, 2, dark);
      block(W*.46, D*.39, 51, W*.08, D*.08, 12, dark);
      block(W*.22, D*.15, 63, W*.56, D*.56, 14, '#ffe7aa', 4);
      break;
    case 'chair':
      legs(42);
      for (const x of [3,W-7]) block(x, 3, 42, 4, 4, 43, dark);
      block(0, 2, 66, W, 6, 22, wood, 2);
      block(0, 0, 42, W, D, 4, wood);
      block(1, 7, 46, W-2, D-8, 6, fabric, 3);
      break;
  }
  return parts;
}
