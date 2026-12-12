import { Link } from '../lib/router';

export function NotFound({ message = '찾을 수 없는 화면이에요' }: { message?: string }) {
  return (
    <main className="page narrow center">
      <p className="brand">놓아봄</p>
      <h1>{message}</h1>
      <p className="muted">주소가 바뀌었거나 지워졌을 수 있어요.</p>
      <Link className="btn primary" to="/rooms">내 방으로</Link>
    </main>
  );
}
