# @noahbom/engine

놓아봄 P0 제약 검사 엔진 (기획서 6-1~6-3, 6-6, 6-9). 화면·3D와 분리된 순수 TypeScript라 브라우저에서 그대로 돌아갑니다.

```bash
npm install
npm test          # 단위 테스트 (대표 장면 포함)
npm run typecheck
npm run build     # dist/
```

## 무엇을 판정하나

| 판정 | 결과 | 파일 |
|---|---|---|
| 방 밖·몸체 겹침 | 놓기 자체를 거절 | `evaluate.ts` `checkPlacement` |
| 의자 빼는 자리·옷장 문(여닫이/슬라이딩)·방문 회전 영역 | 🔴 겹침 | `furniture.ts`, `evaluate.ts` |
| 문 → 가구 앞 통로 | 🔴 좁음/막힘, 통로 폭(5cm 단위) | `passage.ts` |
| 여유 5cm 미만 | 🟡 빠듯함 + 다시 잴 치수 | `evaluate.ts` |
| 높은 가구가 창 가림 / 못 쓰는 벽에 등 붙임 | 🟡 / 🔴 | `evaluate.ts` |
| 가장 큰 빈 바닥 | 직사각형(10cm 격자) | `freeFloor.ts` |

## 사용 예

```ts
import { LayoutSession } from '@noahbom/engine';

const s = new LayoutSession(room, currentLayout);          // 원래 방은 읽기 전용
s.apply({ type: 'place', id: 'desk', x: 60, y: 0, rotation: 0 });
s.evaluate().issues;     // [{ message: '책상 의자 빼는 자리와 옷장 문 여는 자리가 겹쳐요', ... }]
s.apply({ type: 'place', id: 'desk', x: 80, y: 0 });
s.undo(); s.redo();
s.compare().summary;     // ['책상을 돌려서 옮겼어요', ...]
s.save('창가 책상');
```

- 좌표: 방 왼쪽 위가 원점, x 오른쪽, y 아래, cm. 회전은 시계 방향(0 = 앞면이 아래).
- 기존 가구를 자동으로 옮기지 않습니다. 모든 변경은 사용자 조작 하나 = 되돌리기 한 단계.
- 잠근 가구는 옮기기·돌리기·빼기가 거절됩니다.

## 기준값은 잠정

`src/criteria.ts`의 숫자(통로 60cm, 의자 공간 70cm, 빠듯함 5cm 등)는 모두 **잠정값**입니다. 출처를 확보하면 이 파일만 고치면 됩니다. 화면 문장에는 기준값을 쓰지 않습니다.

## 알려진 한계

- 통로 폭은 5cm 격자로 재므로 실제보다 최대 5cm 넉넉하게 나올 수 있습니다.
- 빈 바닥은 칸에 조금이라도 걸치면 찬 칸으로 봅니다(보수적).
- 방은 직사각형 하나, 가구는 침대·책상·옷장 3종만 다룹니다(기획 범위).
