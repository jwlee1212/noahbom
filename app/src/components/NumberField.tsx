import { useState } from 'react';

export function NumberField({ label, value, onChange, min = 0, max = 2000, suffix = 'cm' }: {
  label: string; value: number; onChange: (v: number) => void; min?: number; max?: number; suffix?: string;
}) {
  const [text, setText] = useState(String(value));
  const [last, setLast] = useState(value);
  if (value !== last) { setLast(value); setText(String(value)); }
  return (
    <label className="num">
      <span>{label}</span>
      <span className="num-box">
        <input inputMode="numeric" value={text}
          onChange={e => setText(e.target.value.replace(/[^0-9]/g, ''))}
          onBlur={e => {
            // 상태가 아직 안 바뀌었을 수 있으니 입력칸에 보이는 값을 읽는다.
            const raw = e.currentTarget.value.replace(/[^0-9]/g, '');
            const v = Math.min(max, Math.max(min, Number(raw) || min));
            setText(String(v));
            if (v !== value) onChange(v);
          }}
          onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }} />
        <em>{suffix}</em>
      </span>
    </label>
  );
}
