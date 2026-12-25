import { KIND_NAMES, type Furniture, type FurnitureKind } from '@noahbom/engine';

export interface Preset {
  label: string;
  width: number;
  depth: number;
  doorType?: 'hinged' | 'sliding';
}

/**
 * 기본 규격(잠정). 판매 규격을 확인하면 이 표만 고친다.
 * 침대는 매트리스 기준 — 프레임은 더 클 수 있어 빠듯하면 실측을 안내한다.
 */
export const PRESETS: Record<FurnitureKind, Preset[]> = {
  dresser: [{ label: '80×45', width: 80, depth: 45 }, { label: '120×50', width: 120, depth: 50 }],
  hanger: [{ label: '90×45', width: 90, depth: 45 }, { label: '120×50', width: 120, depth: 50 }],
  vanity: [{ label: '80×45', width: 80, depth: 45 }, { label: '100×50', width: 100, depth: 50 }],
  fridge: [{ label: '60×65', width: 60, depth: 65 }, { label: '90×80', width: 90, depth: 80 }],
  washer: [{ label: '60×65', width: 60, depth: 65 }, { label: '70×75', width: 70, depth: 75 }],
  purifier: [{ label: '32×32', width: 32, depth: 32 }, { label: '42×42', width: 42, depth: 42 }],
  mirror: [{ label: '45×30', width: 45, depth: 30 }, { label: '65×35', width: 65, depth: 35 }],
  dryer: [{ label: '110×55', width: 110, depth: 55 }, { label: '150×60', width: 150, depth: 60 }],
  cart: [{ label: '45×35', width: 45, depth: 35 }, { label: '60×40', width: 60, depth: 40 }],
  piano: [{ label: '135×40', width: 135, depth: 40 }, { label: '150×45', width: 150, depth: 45 }],
  dining: [{ label: '100×70', width: 100, depth: 70 }, { label: '140×80', width: 140, depth: 80 }],
  bench: [{ label: '90×38', width: 90, depth: 38 }, { label: '120×40', width: 120, depth: 40 }],
  custom: [{ label: '60×40', width: 60, depth: 40 }],
  bed: [
    { label: '싱글', width: 100, depth: 200 },
    { label: '슈퍼싱글', width: 110, depth: 200 },
    { label: '더블', width: 140, depth: 200 },
    { label: '퀸', width: 150, depth: 200 },
    { label: '킹', width: 160, depth: 200 },
  ],
  desk: [
    { label: '100cm', width: 100, depth: 60 },
    { label: '120cm', width: 120, depth: 60 },
    { label: '140cm', width: 140, depth: 70 },
  ],
  sofa: [
    { label: '2인용', width: 150, depth: 82 },
    { label: '1인용', width: 85, depth: 80 },
    { label: '3인용', width: 210, depth: 90 },
  ],
  table: [
    { label: '기본', width: 90, depth: 50 },
    { label: '미니', width: 60, depth: 40 },
    { label: '와이드', width: 120, depth: 60 },
  ],
  tvstand: [
    { label: '120cm', width: 120, depth: 40 },
    { label: '160cm', width: 160, depth: 40 },
    { label: '200cm', width: 200, depth: 45 },
  ],
  bookshelf: [
    { label: '60cm', width: 60, depth: 30 },
    { label: '80cm', width: 80, depth: 30 },
    { label: '120cm', width: 120, depth: 35 },
  ],
  nightstand: [
    { label: '기본', width: 40, depth: 35 },
    { label: '슬림', width: 30, depth: 30 },
    { label: '와이드', width: 55, depth: 40 },
  ],
  chair: [
    { label: '기본', width: 45, depth: 48 },
    { label: '미니', width: 38, depth: 40 },
    { label: '와이드', width: 55, depth: 55 },
  ],
  wardrobe: [
    { label: '여닫이 60', width: 60, depth: 60, doorType: 'hinged' },
    { label: '여닫이 80', width: 80, depth: 60, doorType: 'hinged' },
    { label: '여닫이 100', width: 100, depth: 60, doorType: 'hinged' },
    { label: '여닫이 120', width: 120, depth: 60, doorType: 'hinged' },
    { label: '슬라이딩 120', width: 120, depth: 60, doorType: 'sliding' },
    { label: '슬라이딩 160', width: 160, depth: 60, doorType: 'sliding' },
  ],
};

export const KIND_LABEL = KIND_NAMES;
export const CATEGORIES = {
  기본: ['bed', 'desk', 'wardrobe'],
  거실: ['sofa', 'table', 'tvstand'],
  '수납·의자': ['bookshelf', 'nightstand', 'chair'],
  옷방: ['dresser', 'hanger', 'vanity'],
  가전: ['fridge', 'washer', 'purifier'],
  생활: ['mirror', 'dryer', 'cart'],
  기타: ['piano', 'dining', 'bench'],

} as const satisfies Record<string, readonly FurnitureKind[]>;
export type Category = keyof typeof CATEGORIES;

export function presetName(kind: FurnitureKind, p: Preset): string {
  return `${p.label} ${KIND_LABEL[kind]}`;
}

/** 같은 종류가 이미 있으면 "책상 2"처럼 번호를 붙인다. */
export function nextName(kind: FurnitureKind, existing: Furniture[]): string | undefined {
  const same = existing.filter(f => f.kind === kind).length;
  return same === 0 ? undefined : `${KIND_LABEL[kind]} ${same + 1}`;
}
