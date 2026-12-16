import { ArrowLeft, ArrowRight, Sparkles } from 'lucide-react';
import { RoomProgress } from '../components/RoomProgress';
import { CategoryTabs } from '../components/FurnitureTray';
import { ObjectArt } from '../components/StudioArt';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  PRIORITY_LABEL,
  type FurnitureKind, type Layout, type Priority, type RecommendItem, type RecommendResult, type Room,
} from '@noahbom/engine';
import type { Pick, PickMode, PlanState } from '../lib/doc';
import { track } from '../lib/events';
import { runRecommend } from '../lib/recommendClient';
import { CATEGORIES, KIND_LABEL, PRESETS, type Category } from '../presets';
import { Mascot } from '../components/Mascot';
import { NumberField } from '../components/NumberField';
import { OptionsView, Progress } from '../components/OptionsView';
import { PlanSvg } from '../components/PlanSvg';

const KINDS = Object.values(CATEGORIES).flat();
const getPick = (plan: PlanState, k: FurnitureKind): Pick => plan.picks[k] ?? { mode: 'none' };
const MODE_LABEL: Record<PickMode, string> = { own: '가져갈 가구', buy: '새로 살 가구', none: '안 넣어요' };
/** 가져갈 가구를 고르면 처음 채워 둘 크기. */
function ownDefault(k: FurnitureKind) {
  const { width, depth, doorType } = PRESETS[k][CATEGORIES.기본.some(kind => kind === k) ? 1 : 0]!;
  return { width, depth, doorType };
}

export function itemsOf(plan: PlanState): RecommendItem[] {
  return KINDS.filter(k => getPick(plan, k).mode !== 'none').map(k => {
    const p = getPick(plan, k);
    if (p.mode === 'own') {
      return {
        id: k, kind: k, owned: true,
        sizes: [{ width: p.width ?? ownDefault(k).width, depth: p.depth ?? ownDefault(k).depth, ...(k === 'wardrobe' ? { doorType: p.doorType ?? 'hinged' } : {}) }],
      };
    }
    return { id: k, kind: k, sizes: PRESETS[k].map(pr => ({ width: pr.width, depth: pr.depth, label: pr.label, ...(pr.doorType ? { doorType: pr.doorType } : {}) })) };
  });
}

export function EmptyRoomPlanner({ room, plan, title, status, onHome, onPlanChange, onBack, onChoose }: {
  room: Room;
  plan: PlanState;
  title: string;
  status: ReactNode;
  onHome: () => void;
  onPlanChange: (p: PlanState) => void;
  onBack: () => void;
  onChoose: (layout: Layout, how: 'A' | 'B' | 'manual') => void;
}) {
  const [category, setCategory] = useState<Category>('기본');
  const [progress, setProgress] = useState<number | null>(null);
  const [result, setResult] = useState<RecommendResult | null>(null);
  const [error, setError] = useState(false);
  const jobRef = useRef<ReturnType<typeof runRecommend> | null>(null);
  const viewHeading = useRef<HTMLHeadingElement>(null);
  const moveFocus = useRef(false);
  const state = progress !== null ? 'working' : result ? 'result' : 'picks';
  useEffect(() => () => { jobRef.current?.cancel(); jobRef.current = null; }, []);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    window.scrollTo(0, 0);
    viewHeading.current?.focus({ preventScroll: true });
  }, [state]);

  const items = itemsOf(plan);
  const changePlan = () => {
    jobRef.current?.cancel();
    jobRef.current = null;
    setResult(null); setError(false); setProgress(null);
  };
  const setPick = (k: FurnitureKind, p: Pick) => { changePlan(); onPlanChange({ ...plan, picks: { ...plan.picks, [k]: p } }); };
  const setPriority = (priority: Priority) => { changePlan(); onPlanChange({ ...plan, priority }); };

  const run = () => {
    if (jobRef.current || items.length === 0) return;
    moveFocus.current = true;
    setResult(null); setError(false); setProgress(0);
    const t0 = performance.now();
    const job = runRecommend({ room, items, priority: plan.priority }, p => {
      if (jobRef.current === job) setProgress(p);
    });
    jobRef.current = job;
    job.promise.then(res => {
      if (jobRef.current !== job) return;
      jobRef.current = null;
      moveFocus.current = true;
      setProgress(null);
      setResult(res);
      track('recommend', {
        ms: Math.round(performance.now() - t0), options: res.options.length, priority: plan.priority, failure: !!res.failure,
        picks: KINDS.map(k => getPick(plan, k).mode[0]).join(''),
      });
    }, () => {
      if (jobRef.current !== job) return;
      jobRef.current = null;
      moveFocus.current = true;
      setProgress(null); setError(true);
    });
  };

  const backToPicks = () => {
    moveFocus.current = true;
    changePlan();
  };

  return (
    <div className="screen planner-journey">
      <header className="topbar">
        <div className="topbar-left">
          <button className="brand-btn" type="button" onClick={onHome} aria-label="내 방으로"><ArrowLeft size={20} className="phone"/><span className="wide-only">놓아봄</span></button>
          <span className="room-title">{title}</span>
        </div>
        <RoomProgress step={2} furniture="가구 고르기"/>
        <div className="row tight">{status}</div>
      </header>
      {state !== 'picks' ? (
        <main className="planner-outcome journey-enter">
          <div className="planner-view-head">
            <p className="journey-kicker"><Sparkles size={15} aria-hidden="true"/> {state === 'working' ? '배치 계산 중' : '맞춤 배치 결과'}</p>
            <h1 ref={viewHeading} tabIndex={-1}>{state === 'working' ? '내 방에 맞는 배치를 찾고 있어요'
              : result?.options.length ? '어떤 배치가 더 마음에 드나요?' : '이번 조건에 맞는 배치를 찾지 못했어요'}</h1>
            {result && <p className="help">고른 가구 {items.length}개 · {PRIORITY_LABEL[plan.priority]} 우선</p>}
          </div>
          {progress !== null && <Progress value={progress} onCancel={backToPicks}/>}
          {result && result.options.length > 0 && <OptionsView room={room} result={result} chooseLabel="이 배치로 시작"
            onChoose={(layout, i) => onChoose(layout, i === 0 ? 'A' : 'B')}/>}
          {result?.failure && <p className="notice info">{result.failure}</p>}
          {result && <div className="row planner-outcome-actions">
            <button className="btn" type="button" onClick={backToPicks}><ArrowLeft size={17}/> 가구 선택 바꾸기</button>
            {!result.options.length && <button className="btn" type="button" onClick={() => onChoose({ furniture: [] }, 'manual')}>빈방에 직접 놓기</button>}
          </div>}
        </main>
      ) : (
      <main className="layout planner-input">
        <section className="canvas-card planner-canvas" aria-label="입력한 방">
          <div className="planner-room-label"><b>입력한 방</b><span>{room.width} × {room.depth} cm</span></div>
          <div className="canvas-frame">
            <PlanSvg room={room} layout={{ furniture: [] }} label="빈방 평면도" />
            <Mascot mood="idle"/>
          </div>
        </section>

        <section className="panel" aria-labelledby="planner-picks-title">
          <div className="group">
            <p className="journey-kicker">필수 가구</p>
            <h1 id="planner-picks-title" ref={viewHeading} tabIndex={-1}>이 방에 넣을 가구를 골라 주세요</h1>
            <p className="help">가져갈 가구는 실측 크기를, 새로 살 가구는 맞는 규격을 찾아드려요.</p>
            {error && <p className="notice error" role="alert">배치를 계산하지 못했어요. 다시 시도해 주세요.</p>}
          </div>
          <div className="group">
            <CategoryTabs category={category} onCategory={setCategory}/>
            <span className="help" role="status">선택한 가구 {items.length}개{items.length ? ' · ' + items.map(it => KIND_LABEL[it.kind]).join(', ') : ''}</span>
          </div>
          {CATEGORIES[category].map(k => {
            const p = getPick(plan, k);
            return (
              <div key={k} className={`group card pick ${p.mode}`}>
                <div className="item-head"><ObjectArt kind={k}/><b>{KIND_LABEL[k]}</b></div>
                <div className="seg small" role="group" aria-label={`${KIND_LABEL[k]} 어떻게 할지`}>
                  {(['own', 'buy', 'none'] as PickMode[]).map(m => (
                    <button key={m} type="button" aria-pressed={p.mode === m}
                      onClick={() => setPick(k, m === 'own' ? { ...ownDefault(k), ...(p.width ? { width: p.width, depth: p.depth } : {}), mode: 'own' } : { ...p, mode: m })}>
                      {MODE_LABEL[m]}
                    </button>
                  ))}
                </div>
                {p.mode === 'own' && (
                  <>
                    <div className="row">
                      <NumberField label="폭" value={p.width ?? ownDefault(k).width} min={30} max={400} onChange={v => setPick(k, { ...p, width: v })} />
                      <NumberField label={k === 'bed' ? '길이' : '깊이'} value={p.depth ?? ownDefault(k).depth} min={30} max={400} onChange={v => setPick(k, { ...p, depth: v })} />
                    </div>
                    {k === 'wardrobe' && (
                      <div className="seg small" role="group" aria-label="옷장 문">
                        <button type="button" aria-pressed={(p.doorType ?? 'hinged') === 'hinged'} onClick={() => setPick(k, { ...p, doorType: 'hinged' })}>여닫이</button>
                        <button type="button" aria-pressed={p.doorType === 'sliding'} onClick={() => setPick(k, { ...p, doorType: 'sliding' })}>슬라이딩</button>
                      </div>
                    )}
                    <div className="chips">
                      {PRESETS[k].filter(pr => k !== 'wardrobe' || (pr.doorType ?? 'hinged') === (p.doorType ?? 'hinged')).map(pr => (
                        <button key={pr.label} type="button" className="chip-btn" aria-pressed={pr.width === p.width && pr.depth === p.depth}
                          onClick={() => setPick(k, { ...p, width: pr.width, depth: pr.depth })}>{pr.label}</button>
                      ))}
                    </div>
                  </>
                )}
                {p.mode === 'buy' && <p className="help">{PRESETS[k].map(pr => pr.label).join(' · ')} 중에서 이 방에 맞는 규격을 찾아요.</p>}
              </div>
            );
          })}
          <div className="group">
            <span className="label">가장 중요한 것</span>
            <div className="seg" role="group" aria-label="가장 중요한 것">
              {(Object.keys(PRIORITY_LABEL) as Priority[]).map(pr => (
                <button key={pr} type="button" aria-pressed={plan.priority === pr} onClick={() => setPriority(pr)}>{PRIORITY_LABEL[pr]}</button>
              ))}
            </div>
          </div>
          <div className="planner-secondary">
            <button className="link" type="button" onClick={onBack}><ArrowLeft size={15}/> 방 치수 다시 입력</button>
            <button className="link" type="button" onClick={() => onChoose({ furniture: [] }, 'manual')}>추천 없이 직접 놓기</button>
          </div>
        </section>
        <div className="planner-action">
          <span>{items.length ? <><b>{items.length}개</b> 선택</> : '가구를 하나 이상 골라 주세요'}</span>
          <button className="btn primary" type="button" onClick={run} disabled={!items.length}>
            배치 추천받기 <ArrowRight size={18} aria-hidden="true"/>
          </button>
        </div>
      </main>
      )}
    </div>
  );
}
