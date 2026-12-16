import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

interface Props {
  title: string;
  onClose?: () => void;
  children: ReactNode;
  wide?: boolean;
  /** 바깥을 눌러도 닫지 않는다(꼭 골라야 하는 질문). */
  modal?: boolean;
  /** 처음 열 때 포커스: 첫 입력칸(기본) 또는 창 자체(휴대폰 자판이 바로 뜨지 않게). */
  focus?: 'first' | 'dialog';
}

let openCount = 0;

export function Modal({ title, onClose, children, wide, modal, focus = 'first' }: Props) {
  const box = useRef<HTMLDivElement>(null);
  // 닫기 함수는 렌더마다 바뀔 수 있으니 ref로 들고, 포커스 처리는 처음 열 때 한 번만 한다.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const modalRef = useRef(modal);
  modalRef.current = modal;
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    const first = focus === 'dialog' ? box.current
      : box.current?.querySelector<HTMLElement>('input, select, textarea, button:not([data-close]), a[href]');
    (first ?? box.current)?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      // 창이 겹쳐 있으면 맨 위 창만 키를 받는다.
      const all = document.querySelectorAll('.modal-back');
      if (all[all.length - 1] !== box.current?.parentElement) return;
      if (e.key === 'Escape' && closeRef.current && !modalRef.current) { e.stopPropagation(); closeRef.current(); }
      if (e.key === 'Tab' && box.current) {
        const items = [...box.current.querySelectorAll<HTMLElement>('input, select, textarea, button, a[href]')].filter(el => !el.hasAttribute('disabled'));
        if (!items.length) return;
        const i = items.indexOf(document.activeElement as HTMLElement);
        if (e.shiftKey && i <= 0) { e.preventDefault(); items[items.length - 1]!.focus(); }
        else if (!e.shiftKey && (i === -1 || i === items.length - 1)) { e.preventDefault(); items[0]!.focus(); }
      }
    };
    window.addEventListener('keydown', onKey, true);
    openCount++;
    document.body.classList.add('has-modal');
    return () => {
      window.removeEventListener('keydown', onKey, true);
      openCount = Math.max(0, openCount - 1);
      if (!openCount) document.body.classList.remove('has-modal');
      if (prev && document.contains(prev)) prev.focus?.();
    };
  }, []);

  return createPortal(
    <div className="modal-back" onPointerDown={e => { if (e.target === e.currentTarget && onClose && !modal) onClose(); }}>
      <div ref={box} className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1}>
        <div className="modal-head">
          <h2>{title}</h2>
          {onClose && !modal && <button className="btn icon ghost" type="button" data-close onClick={onClose} aria-label="닫기">✕</button>}
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}
