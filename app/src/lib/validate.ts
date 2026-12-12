/** 서버와 같은 입력 규칙(화면에서 먼저 알려 주기용). 문장도 서버와 같다. */

export function passwordProblem(pw: string): string | null {
  if (!pw) return '비밀번호를 입력해 주세요';
  if (pw.length < 8) return '비밀번호는 8자 이상으로 정해 주세요';
  if (pw.length > 64) return '비밀번호는 64자까지 쓸 수 있어요';
  if (/\s/.test(pw)) return '비밀번호에는 띄어쓰기를 넣을 수 없어요';
  if (!/[A-Za-z]/.test(pw) || !/[0-9]/.test(pw)) return '영문과 숫자를 섞어 주세요';
  return null;
}

export function emailProblem(email: string): string | null {
  const e = email.trim();
  if (!e) return '이메일을 입력해 주세요';
  if (e.length > 254) return '이메일이 너무 길어요';
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)) return '이메일 형식을 확인해 주세요';
  return null;
}

export function nicknameProblem(nick: string): string | null {
  const n = nick.trim();
  if (!n) return '닉네임을 입력해 주세요';
  if (n.length < 2 || n.length > 12) return '닉네임은 2~12자로 정해 주세요';
  if (!/^[\p{L}\p{N}][\p{L}\p{N} _.-]*$/u.test(n)) return '닉네임에는 한글·영문·숫자만 쓸 수 있어요';
  return null;
}

/** "3분 전", "어제", "12월 3일" */
export function relativeTime(iso: string, now = Date.now()): string {
  const t = new Date(iso).getTime();
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return '방금';
  if (s < 3600) return `${Math.floor(s / 60)}분 전`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간 전`;
  if (s < 172800) return '어제';
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date(now).getFullYear();
  return sameYear ? `${d.getMonth() + 1}월 ${d.getDate()}일` : `${d.getFullYear()}년 ${d.getMonth() + 1}월 ${d.getDate()}일`;
}
