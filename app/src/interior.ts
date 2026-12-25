import type { Interior } from '@noahbom/engine';

export const wallpapers = {
  linen: ['리넨', '#f3f0ea'], sage: ['세이지', '#bacdb7'], mist: ['안개빛', '#b2c9dc'],
  rose: ['로즈', '#e8bdb6'], clay: ['테라코타', '#bc7962'], slate: ['슬레이트', '#516370'],
} as const;
export const floors = {
  oak: ['오크', '#e0bd92'], birch: ['자작나무', '#f4e6ce'],
  walnut: ['월넛', '#916549'], ash: ['애쉬', '#bbb8af'],
} as const;
export const lights = {
  warm: ['전구색', '#ffdaa1'], neutral: ['주백색', '#fff8e8'],
  cool: ['주광색', '#d5eaff'], sunset: ['노을빛', '#ffa684'],
} as const;

export function palette(style: Interior = {}) {
  return {
    wall: wallpapers[style.wallpaper ?? 'linen']?.[1] ?? wallpapers.linen[1],
    floor: floors[style.flooring ?? 'oak']?.[1] ?? floors.oak[1],
    lamp: lights[style.light ?? 'neutral']?.[1] ?? lights.neutral[1],
    brightness: Math.max(0, Math.min(100, style.brightness ?? 70)),
  };
}
