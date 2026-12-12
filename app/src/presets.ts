import type { Furniture, FurnitureKind } from '@noahbom/engine';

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
  wardrobe: [
    { label: '여닫이 60', width: 60, depth: 60, doorType: 'hinged' },
    { label: '여닫이 80', width: 80, depth: 60, doorType: 'hinged' },
    { label: '여닫이 100', width: 100, depth: 60, doorType: 'hinged' },
    { label: '여닫이 120', width: 120, depth: 60, doorType: 'hinged' },
    { label: '슬라이딩 120', width: 120, depth: 60, doorType: 'sliding' },
    { label: '슬라이딩 160', width: 160, depth: 60, doorType: 'sliding' },
  ],
};

export const KIND_LABEL: Record<FurnitureKind, string> = { bed: '침대', desk: '책상', wardrobe: '옷장' };

export function presetName(kind: FurnitureKind, p: Preset): string {
  return kind === 'desk' ? `${p.label} 책상` : kind === 'bed' ? `${p.label} 침대` : `${p.label} 옷장`;
}

/** 같은 종류가 이미 있으면 "책상 2"처럼 번호를 붙인다. */
export function nextName(kind: FurnitureKind, existing: Furniture[]): string | undefined {
  const same = existing.filter(f => f.kind === kind).length;
  return same === 0 ? undefined : `${KIND_LABEL[kind]} ${same + 1}`;
}
