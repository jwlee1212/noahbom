import type { Layout, Room } from '@noahbom/engine';
import { api } from './api';

/** 공유 링크에 담는 사본. 만든 사람의 이메일·닉네임은 넣지 않는다. */
export interface ShareSnapshot {
  v: 1;
  room: Room;
  original: Layout;
  working: Layout;
  /** 무엇을 공유했는지(바꿔본 방 또는 저장본 이름). */
  label: string;
  /** 만들 때의 달라진 점 문장. */
  summary: string[];
}

export interface ShareLink {
  token: string;
  title: string;
  createdAt: string;
}

export interface PublicShare {
  title: string;
  snapshot: ShareSnapshot;
  createdAt: string;
}

export const shares = {
  list: (roomId: string) => api<ShareLink[]>(`/api/rooms/${encodeURIComponent(roomId)}/shares`),
  create: (roomId: string, title: string, snapshot: ShareSnapshot) =>
    api<ShareLink>(`/api/rooms/${encodeURIComponent(roomId)}/shares`, { method: 'POST', body: { title, snapshot } }),
  revoke: (roomId: string, token: string) =>
    api<void>(`/api/rooms/${encodeURIComponent(roomId)}/shares/${encodeURIComponent(token)}`, { method: 'DELETE' }),
  open: (token: string) => api<PublicShare>(`/api/shares/${encodeURIComponent(token)}`, { quiet401: true }),
};

export function shareUrl(token: string): string {
  return `${location.origin}/s/${token}`;
}

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}
