import { lazy, Suspense, useEffect, useRef } from 'react';
import { AuthProvider, useAuth } from './lib/auth';
import { setConsentSource, track } from './lib/events';
import { getPrefs } from './lib/prefs';
import { match, navigate, useLocation } from './lib/router';
import { Modal } from './components/Modal';
import { DevMailbox } from './screens/DevMailbox';
import { Forgot } from './screens/Forgot';
import { Goodbye } from './screens/Goodbye';
import { Login } from './screens/Login';
import { NewRoom } from './screens/NewRoom';
import { NotFound } from './screens/NotFound';
import { ResetPassword } from './screens/ResetPassword';
import { RoomPage } from './screens/RoomPage';
import { Rooms } from './screens/Rooms';
import { Settings } from './screens/Settings';
import { SharedView } from './screens/SharedView';
import { scanBridge } from './lib/native';
import { NativeScan, Scan } from './screens/Scan';
import { Signup } from './screens/Signup';
import { Welcome } from './screens/Welcome';
import { Withdraw } from './screens/Withdraw';

const Walk = lazy(() => import('./screens/Walk').then(({ Walk }) => ({ default: Walk })));

export function App() {
  return (
    <AuthProvider>
      <Routes />
    </AuthProvider>
  );
}

function Splash() {
  return <main className="splash" aria-busy="true"><p className="brand">놓아봄</p></main>;
}

/** 내 방 화면들: 로그인했거나 둘러보기를 고른 경우만. */
function needsRooms(path: string): boolean {
  return path === '/rooms' || path.startsWith('/rooms/');
}

function Routes() {
  const auth = useAuth();
  const { path } = useLocation();
  const userRef = useRef(auth.user);
  userRef.current = auth.user;

  useEffect(() => {
    setConsentSource(() => (userRef.current ? userRef.current.researchConsent : getPrefs().guestResearch));
  }, []);
  useEffect(() => { track('screen', { path: path.replace(/\/(local-)?\d+/g, '/:id').replace(/\/s\/[^/]+/, '/s/:token') }); }, [path]);

  const allowed = auth.status === 'user' || auth.browsing;
  useEffect(() => {
    if (auth.status === 'loading') return;
    if (path === '/') navigate(allowed ? '/rooms' : '/welcome', { replace: true });
    else if (needsRooms(path) && !allowed && !auth.expired) navigate('/welcome', { replace: true });
    else if (path === '/settings/withdraw' && auth.status !== 'user' && !auth.expired) navigate('/settings', { replace: true });
  }, [auth.status, allowed, auth.expired, path]);

  if (auth.status === 'loading') return <Splash />;

  let screen: React.ReactNode;
  let p: Record<string, string> | null;
  if (path === '/' || (needsRooms(path) && !allowed && !auth.expired)) screen = <Splash />;
  else if (path === '/welcome') screen = <Welcome />;
  else if (path === '/native-scan' && scanBridge) screen = <NativeScan />;
  else if (path === '/scan') screen = <Scan />;
  else if (path === '/signup') screen = <Signup />;
  else if (path === '/login') screen = <Login />;
  else if (path === '/forgot') screen = <Forgot />;
  else if (path === '/reset-password') screen = <ResetPassword />;
  else if (path === '/dev/mailbox') screen = <DevMailbox />;
  else if (path === '/rooms') screen = <Rooms />;
  else if (path === '/rooms/new') screen = <NewRoom />;
  else if ((p = match('/rooms/:id/walk', path))) screen = <Walk key={p.id} source={{ kind: 'room', id: p.id! }} />;
  else if ((p = match('/rooms/:id', path))) screen = <RoomPage key={p.id} id={p.id!} />;
  else if (path === '/settings') screen = <Settings />;
  else if (path === '/settings/withdraw') screen = <Withdraw />;
  else if (path === '/goodbye') screen = <Goodbye />;
  else if ((p = match('/s/:token/walk', path))) screen = <Walk key={p.token} source={{ kind: 'share', token: p.token! }} />;
  else if ((p = match('/s/:token', path))) screen = <SharedView key={p.token} token={p.token!} />;
  else screen = <NotFound />;

  return (
    <>
      <Suspense fallback={<Splash />}>{screen}</Suspense>
      {auth.expired && (
        <Modal title="다시 로그인해 주세요" modal>
          <p>로그인한 지 오래되어 연결이 끊겼어요. 하던 편집은 이 기기에 잠시 보관해 두었다가, 다시 로그인하면 저장해요.</p>
          <div className="row end">
            <button className="btn" type="button" onClick={() => { auth.clearExpired(); navigate('/welcome'); }}>처음 화면으로</button>
            <button className="btn primary" type="button" onClick={() => {
              auth.clearExpired();
              navigate(`/login?expired=1&next=${encodeURIComponent(location.pathname + location.search)}`);
            }}>로그인하기</button>
          </div>
        </Modal>
      )}
    </>
  );
}
