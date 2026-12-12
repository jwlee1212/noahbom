import { useAuth } from './auth';
import { localRooms, remoteRooms, type RoomStore } from './rooms';

/** 로그인했으면 서버, 둘러보기면 이 기기 저장소. */
export function useStore(): RoomStore {
  const auth = useAuth();
  return auth.user ? remoteRooms : localRooms;
}
