import { usePrefs } from '../lib/prefs';

export type WallStep = 'size' | 'doors' | 'extras';

export function WallTutorial({ step, hasDoor, scanned, editing, onClose }: {
  step: WallStep; hasDoor: boolean; scanned?: boolean; editing?: boolean; onClose: () => void;
}) {
  const { mascot } = usePrefs();
  const [number, pose, title, hint]: [number, string, string, string] = step === 'size'
    ? [1, 'measure', scanned ? '스캔한 크기가 맞나요?' : '방 크기를 알려 주세요',
      scanned ? '스캔한 값은 추정치예요. 직접 잰 길이가 있다면 고쳐 주세요.' : '벽 안쪽에서 반대쪽 벽 안쪽까지 잰 길이를 cm로 적어 주세요.']
    : step === 'doors'
    ? [2, 'push', hasDoor ? '문이 어느 쪽으로 열리나요?' : '방문은 어디에 있나요?',
      hasDoor ? '도면의 곡선을 보고 열리는 방향과 경첩을 맞춰 주세요. 구조물과 인테리어는 나중에 설정해도 돼요.' : '도면에서 문이 있는 벽을 톡 누르거나 아래에서 방문을 추가해 주세요.']
    : [3, 'compare', '더 표시할 곳이 있나요?', '창문이나 콘센트는 벽에, 기둥이나 붙박이장은 바닥에 놓아요. 벽지와 조명도 골라 보세요.'];
  return <section className="wall-coach" aria-label="방 설정 안내">
    {mascot && <img src={`/noa/noa-${pose}.png`} alt=""/>}
    <div>
      <div className="wall-coach-head">
        <span>{mascot ? '노아' : '방 설정'} · {editing ? number - 1 : number}/{editing ? 2 : 3}{step === 'extras' && ' · 선택'}</span>
        <button className="link" type="button" onClick={onClose}>안내 건너뛰기</button>
      </div>
      <div role="status" aria-atomic="true"><h1>{title}</h1><p>{hint}</p></div>
    </div>
  </section>;
}
