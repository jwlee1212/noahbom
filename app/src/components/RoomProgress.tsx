const STAGES = ['방 치수', '', '배치 바꾸기'] as const;

/** 태블릿과 휴대폰에서도 다음 단계를 숨기지 않는다. */
export function RoomProgress({ step, furniture }: { step: 1 | 2; furniture: string }) {
  return <nav className="journey-steps" aria-label="방 만들기 진행 단계">
    <ol>
      {STAGES.map((name, index) => <li key={index} aria-current={index + 1 === step ? 'step' : undefined}
        data-done={index + 1 < step || undefined}>
        <span className="journey-step-number">{index + 1}</span>
        <span>{name || furniture}</span>
      </li>)}
    </ol>
  </nav>;
}
