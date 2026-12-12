import { useId, useState, type InputHTMLAttributes } from 'react';

interface Props extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> {
  label: string;
  value: string;
  onChange: (v: string) => void;
  error?: string | null;
  hint?: string;
  /** 비밀번호 보기 버튼. */
  reveal?: boolean;
}

export function Field({ label, value, onChange, error, hint, reveal, type = 'text', ...rest }: Props) {
  const id = useId();
  const [shown, setShown] = useState(false);
  const msgId = `${id}-msg`;
  return (
    <div className={`field ${error ? 'has-error' : ''}`}>
      <label htmlFor={id}>{label}</label>
      <div className="field-box">
        <input id={id} value={value} onChange={e => onChange(e.target.value)} type={reveal && shown ? 'text' : type}
          aria-invalid={!!error} aria-describedby={error || hint ? msgId : undefined} {...rest} />
        {reveal && (
          <button type="button" className="field-eye" onClick={() => setShown(s => !s)} aria-label={shown ? '비밀번호 가리기' : '비밀번호 보기'}>
            {shown ? '가리기' : '보기'}
          </button>
        )}
      </div>
      {error ? <p className="field-error" id={msgId} role="alert">{error}</p> : hint ? <p className="field-hint" id={msgId}>{hint}</p> : null}
    </div>
  );
}

export function Check({ checked, onChange, children, required }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; required?: boolean }) {
  return (
    <label className="check-row">
      <input type="checkbox" checked={checked} onChange={e => onChange(e.target.checked)} />
      <span>{required && <b className="req">필수</b>}{children}</span>
    </label>
  );
}
