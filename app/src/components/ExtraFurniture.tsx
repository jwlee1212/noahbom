import type { Furniture } from '@noahbom/engine';
import { partsFor, type ExtraKind } from '../furnitureDesign';

type Model = Pick<Furniture, 'width' | 'depth' | 'tone' | 'height' | 'doorType'> & { kind: ExtraKind };

// Project the same model onto the icon or compress height inside its true floor footprint.
export function ExtraFurniture({ model, icon = false }: { model: Model; icon?: boolean }) {
  const parts = partsFor(model);
  const height = Math.max(...parts.map(p => p.y+p.h));
  const { width: W, depth: D, kind } = model;
  const rise = height >= 120 ? .68 : height >= 80 || kind === 'tvstand' ? .55 : .38;
  const project = (x: number, z: number, y: number) => icon
    ? [x-z, (x+z)*.43-y] as const
    : [x, z*(1-rise)+D*rise*(1-y/height)] as const;
  const scale = Math.min(180/(W+D), 161/(height+(W+D)*.43));
  const transform = icon ? `translate(${100-(W-D)*scale/2} ${92+(height-(W+D)*.43)*scale/2}) scale(${scale})` : undefined;

  return <g transform={transform} pointerEvents="none" strokeLinejoin="round">
    {parts.map(({x,z,y,w,d,h,color,radius},i) => {
      const a = project(x,z,y+h), b = project(x+w,z,y+h), c = project(x+w,z+d,y+h), e = project(x,z+d,y+h);
      const u = project(x,z+d,y), v = project(x+w,z+d,y), t = project(x+w,z,y);
      const face = (pts: string, shadow: number) => <>
        <polygon points={pts} fill={color}/>
        <polygon points={pts} fill="#3c241d" fillOpacity={shadow}/>
      </>;
      return <g key={i} stroke="#422b21" strokeOpacity=".12" strokeWidth={icon ? 1 : .45}>
        {icon && face(`${b} ${t} ${v} ${c}`, .27)}
        {face(`${e} ${u} ${v} ${c}`, .12)}
        {icon ? <polygon points={`${a} ${b} ${c} ${e}`} fill={color}/>
          : <rect x={a[0]} y={a[1]} width={w} height={d*(1-rise)} rx={radius} fill={color}/>}
      </g>;
    })}
  </g>;
}
