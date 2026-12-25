import { Hand } from 'lucide-react';
import { useLayoutEffect, useRef } from 'react';
import { withJosa, furnitureName, type Furniture } from '@noahbom/engine';
import { usePrefs } from '../lib/prefs';
import { Mascot, type Mood } from './Mascot';
import './NoaTutorial.css';

export type GuideStep = 'catalog' | 'item' | 'place' | 'back' | 'analysis' | 'return';
interface Props {
  step: GuideStep;
  item?: Furniture;
  onInventory?: () => void;
  result?: string;
  issue?: string;
  onClose: () => void;
}

function instruction({ step, item, result, issue, onInventory }: Props, mascot: boolean): [number, Mood, string, string] {
  switch (step) {
    case 'catalog':
      if (onInventory) return [1, 'push', '내 가구를 놓아 볼까요?', '책상을 눌러 하나씩 놓거나, 가진 가구를 한 번에 골라 보세요.'];
      return [1, 'idle', mascot ? '반가워요, 노아예요!' : '가구 상자부터 열어 봐요', '가구는 끌어서 놓을 수 있어요. 먼저 책상 그림을 눌러 볼까요?'];
    case 'item':
      if (item?.kind === 'desk') return [2, 'stepback', '방 안의 책상을 톡 눌러요', '의자가 얼마나 빠지는지 볼 수 있어요.'];
      if (item?.kind === 'wardrobe') return [2, 'stepback', '방 안의 옷장을 눌러 보세요', '옷장 문이 어떻게 열리는지 볼 수 있어요.'];
      return [2, 'push', `방 안의 ${item ? withJosa(furnitureName(item), '을/를') : '가구를'} 눌러 보세요`, '가구를 고르면 돌리거나 잠글 수 있어요.'];
    case 'place': return [2, 'push', '100cm 책상을 놓아 볼까요?', '누르면 내 방에 추가돼요. 원치 않으면 건너뛰세요.'];
    case 'back': return [2, 'measure', '여기서 크기를 고를 수 있어요', '지금은 왼쪽 화살표로 돌아가 볼까요?'];
    case 'analysis': return [3, 'measure', '‘배치 확인’을 눌러 보세요', result ?? '가구 사이로 다닐 자리가 있는지 살펴봐요.'];
    case 'return': return [4, 'compare', '‘가구’로 돌아가 볼까요?', issue ?? '불편한 곳이 없어요. 이제 자유롭게 꾸며 보세요!'];
  }
}

export function NoaTutorial(props: Props) {
  const { mascot } = usePrefs();
  return <NoaGuide step={props.step} label="가구 배치" instruction={instruction(props, mascot)} total={4} onClose={props.onClose}
    onNext={props.step === 'catalog' ? props.onInventory : undefined}/>;
}

interface GuideProps {
  step: string;
  label: string;
  instruction: [number, Mood, string, string];
  total: number;
  onClose: () => void;
  onNext?: () => void;
}

export function NoaGuide(props: GuideProps) {
  const { mascot } = usePrefs();
  const [number, mood, title, text] = props.instruction;
  const guide = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLDivElement>(null);
  const coach = useRef<HTMLDivElement>(null);
  const close = useRef(props.onClose);
  close.current = props.onClose;

  useLayoutEffect(() => {
    const layer = guide.current!;
    const screen = layer.parentElement!;
    const target = screen.querySelector<HTMLElement | SVGGElement>('[data-guide-target]');
    if (!target) { close.current(); return; }
    const anchor = target.querySelector('.hit') ?? target;
    const outline = ring.current!;
    const message = coach.current!;
    // Keep the real control interactive, including its native keyboard behaviour.
    const inactive: HTMLElement[] = [];
    for (let el: Element = target; el !== screen; el = el.parentElement!) {
      for (const sibling of el.parentElement!.children) {
        if (sibling instanceof HTMLElement && sibling !== el && sibling !== layer && !sibling.inert) {
          sibling.inert = true;
          inactive.push(sibling);
        }
      }
    }
    target.setAttribute('aria-describedby', 'noa-instruction');
    const next = layer.querySelector<HTMLButtonElement>('.guide-next');
    const reveal = () => target.scrollIntoView({
      block: next ? 'end' : screen.classList.contains('wall-setup') ? 'center' : 'nearest',
      inline: 'nearest', behavior: 'instant',
    });
    reveal();
    (next ?? target).focus({ preventScroll: true });

    const position = () => {
      const r = anchor.getBoundingClientRect();
      // Very small furniture still needs room for a fingertip.
      const small = target instanceof SVGElement && Math.min(r.width, r.height) < 44;
      const pad = target instanceof SVGElement ? 5 : 3;
      const dx = Math.max(pad, (44 - r.width) / 2);
      const dy = Math.max(pad, (44 - r.height) / 2);
      outline.classList.toggle('compact', small);
      Object.assign(outline.style, {
        left: r.left - dx + 'px', top: r.top - dy + 'px',
        width: r.width + dx * 2 + 'px', height: r.height + dy * 2 + 'px',
        borderRadius: (target instanceof SVGElement ? 10 : parseFloat(getComputedStyle(target).borderRadius) + pad) + 'px',
      });
      const w = message.offsetWidth, h = message.offsetHeight;
      const vw = window.innerWidth, vh = window.innerHeight;
      const clamp = (value: number, max: number) => Math.max(10, Math.min(value, max - 10));
      const panel = screen.querySelector('.panel')!.getBoundingClientRect();
      const dock = target.closest('.tool-dock');
      const beside = vw > 900 && r.left > w + 44;
      const above = dock && panel.top > h + 32 ? panel.top : r.top - dy;
      const x = beside ? r.left - w - 34 : r.left + (r.width - w) / 2;
      const y = beside ? r.top + (r.height - h) / 2
        : above >= h + 36 ? above - h - 24 : r.bottom + dy + 32;
      message.style.left = clamp(x, vw - w) + 'px';
      message.style.top = clamp(y, vh - h) + 'px';
      outline.classList.toggle('hand-up', r.bottom + 35 > vh);
      outline.classList.toggle('near-right', r.right + 36 > vw);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.body.classList.contains('has-modal')) return;
      e.preventDefault();
      e.stopPropagation();
      close.current();
    };
    position();
    const observer = new ResizeObserver(position);
    for (const el of [screen, anchor, message, target.closest('svg'), screen.querySelector('.panel')]) {
      if (el) observer.observe(el);
    }
    const resize = () => { reveal(); position(); };
    window.addEventListener('resize', resize);
    window.addEventListener('scroll', position, true);
    window.addEventListener('keydown', escape, true);
    return () => {
      observer.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', position, true);
      window.removeEventListener('keydown', escape, true);
      inactive.forEach(el => { el.inert = false; });
      target.removeAttribute('aria-describedby');
    };
  }, [props.step]);

  return <div className="noa-guide" ref={guide}>
    <div key={props.step} className="guide-ring" ref={ring} aria-hidden><Hand size={34} fill="#fffdf4"/></div>
    <div className="guide-coach" ref={coach}>
      <Mascot mood={mood}/>
      <div className="guide-bubble">
        <div className="guide-top">
          <span>{mascot ? '노아' : props.label} · {number}/{props.total}</span>
          {(!props.onNext || number < props.total) && <button type="button" onClick={props.onClose}>건너뛰기</button>}
        </div>
        <div id="noa-instruction" aria-live="polite" aria-atomic="true">
          <div key={props.step} className="guide-copy">
            <strong>{title}</strong>
            <p>{text}</p>
          </div>
        </div>
        {props.onNext && <button className="guide-next" type="button" aria-describedby="noa-instruction" onClick={props.onNext}>
          가구 일괄 등록
        </button>}
      </div>
    </div>
  </div>;
}
