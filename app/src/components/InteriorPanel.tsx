import type { Interior } from '@noahbom/engine';
import { floors, lights, palette, wallpapers } from '../interior';

function Swatches<K extends string>({ label, choices, value, onSelect }: {
  label: string; choices: Record<K, readonly [string,string]>; value: K; onSelect: (k: K) => void;
}) {
  return <div role="group" aria-label={label} className="decor-options">
    <b>{label}</b>
    <div>{(Object.keys(choices) as K[]).map(k => <button type="button" key={k}
      onClick={() => onSelect(k)} aria-pressed={k === value}>
      <i style={{ backgroundColor: choices[k][1] }}/>{choices[k][0]}
    </button>)}</div>
  </div>;
}

export function InteriorPanel({ style = {}, onChange }: { style?: Interior; onChange: (next?: Interior) => void }) {
  const { wall, floor, lamp, brightness } = palette(style);
  return <div className="decor-panel">
    <svg viewBox="0 0 300 128" role="img" aria-label="벽지와 바닥, 조명 색상 미리보기">
      <defs>
        <radialGradient id="roomGlow"><stop stopColor={lamp}/><stop offset="1" stopColor={lamp} stopOpacity="0"/></radialGradient>
      </defs>
      <rect width="300" height="128" fill={wall}/>
      <path fill={floor} d="M0 101L80 74H235L300 101V128H0Z"/>
      <path fill="#483721" opacity=".12" d="M0 0H80V74L0 101Z"/>
      <path fill="#fff" opacity=".2" d="M235 0H300V101L235 74Z"/>
      <path stroke="#4b3725" opacity=".26" strokeWidth=".8" d="M80 74L0 114M107 74L48 128M132 74L110 128M159 74V128M183 74L210 128M210 74L270 128M235 74L300 114"/>
      <path fill="none" stroke="#fffff0" strokeWidth="3" d="M0 100L80 73H235L300 100"/>
      <rect x="95" y="18" width="34" height="39" fill="#e1dbc6" stroke="#fff" strokeWidth="4"/>
      <path fill="#78947e" d="M95 57V45L107 33L129 52V57Z"/><circle cx="117" cy="29" r="6" fill="#f4a666"/>
      <path fill="#754e36" d="M132 60H200V83H132Z"/><path fill="#e3ae7b" d="M134 61H198V78H134Z"/>
      <path stroke="#63452c" d="M166 61V78M127 59H205M159 0V18"/>
      <path fill="#faf6e5" d="M146 25L152 15H166L172 25Z"/>
      <rect width="300" height="128" fill="#101d39" opacity={.34*(1-brightness/100)}/>
      <ellipse cx="159" cy="34" rx="143" ry="98" fill="url(#roomGlow)" opacity={brightness/160}/>
      <ellipse cx="159" cy="25" rx="13" ry="2" fill={brightness ? lamp : '#aaa'}/>
    </svg>
    <Swatches label="벽지" choices={wallpapers} value={style.wallpaper ?? 'linen'} onSelect={wallpaper => onChange({...style,wallpaper})}/>
    <Swatches label="바닥" choices={floors} value={style.flooring ?? 'oak'} onSelect={flooring => onChange({...style,flooring})}/>
    <Swatches label="조명 색상" choices={lights} value={style.light ?? 'neutral'} onSelect={light => onChange({...style,light})}/>
    <label><b>조명 밝기 · {brightness}%</b>
      <input aria-label="조명 밝기" type="range" min="0" max="100" step="5" value={brightness}
        onChange={e => onChange({...style,brightness:Number(e.target.value)})}/>
    </label>
    <p className="help">이 방의 모든 배치에 적용해요. 3D 체험에서는 창문으로 들어오는 빛도 함께 보여요.</p>
    <button className="link" type="button" onClick={() => onChange(undefined)}>기본 인테리어로 되돌리기</button>
  </div>;
}
