import type { PosSource, SizeSource } from './types.js';

/**
 * 판정 기준값 (기획서 7-2, 8-2). 모두 잠정값이며, 출처를 확보하면 이 파일만 고친다.
 * 원래 방과 바꿔본 방은 같은 버전으로 판정한다.
 */
export interface Criteria {
  /** 기준 버전. 기준값을 바꾸면 올린다. */
  version: string;
  /** 통로 최소 폭(cm). 사람을 지름이 이 값인 원으로 본다. */
  passageWidth: number;
  /** 의자 폭(cm). 책상 가운데에 맞춘다. */
  chairWidth: number;
  /** 의자를 뺐을 때 책상 앞면에서 의자 뒤 끝까지(cm). 이만큼은 빼고 앉는다고 본다. */
  chairOutReach: number;
  /** 의자를 넣었을 때 책상 앞면 밖으로 나오는 길이(cm). */
  chairInReach: number;
  /** 의자 앞뒤 길이(cm). 이보다 덜 빠지면 의자를 책상 밑에서 꺼낼 수 없다. */
  chairDepth: number;
  /** 슬라이딩 옷장 앞에 서는 띠 깊이(cm). 작업 여유 가설이라 막히면 '여유 부족'으로만 본다. */
  slidingFrontDepth: number;
  /** 이 폭(cm) 이하인 여닫이 옷장은 문짝 1개, 넘으면 2개로 본다. */
  singleLeafMaxWidth: number;
  /** 값의 출처별 크기 오차 반폭(cm). */
  sizeTolerance: Record<SizeSource, number>;
  /** 값의 출처별 위치 오차 반폭(cm). */
  posTolerance: Record<PosSource, number>;
  /** 출처를 모르는 크기·위치를 무엇으로 볼지. */
  defaultSizeSource: SizeSource;
  defaultPosSource: PosSource;
  /** 명목 간격이 이보다 크면 오차를 따지지 않고 통과로 본다(계산 줄이기). */
  checkMargin: number;
  /** 등면이 벽에서 이 거리(cm) 안이면 벽에 붙은 것으로 본다. */
  wallContact: number;
  /** 판정 격자 한 칸(cm). */
  gridCell: number;
  /** 창을 가리면 경고하는 높은 가구 종류. */
  tallKinds: readonly string[];
  /** 부채꼴(문 회전 영역)을 다각형으로 바꿀 때 쓰는 선분 수(90°당). 호 바깥으로 감싸게 만든다. */
  arcSegments: number;
}

export const DEFAULT_CRITERIA: Criteria = {
  version: 'v4-2026.12',
  passageWidth: 60,
  chairWidth: 60,
  chairOutReach: 70,
  chairInReach: 16,
  chairDepth: 50,
  slidingFrontDepth: 50,
  singleLeafMaxWidth: 60,
  sizeTolerance: { measured: 1, typed: 2, product: 1, scan: 3, spec: 5 },
  posTolerance: { measured: 1, scan: 5, eyeball: 5, planned: 0 },
  defaultSizeSource: 'typed',
  defaultPosSource: 'eyeball',
  checkMargin: 30,
  wallContact: 5,
  gridCell: 10,
  tallKinds: ['wardrobe', 'bookshelf', 'hanger', 'vanity', 'fridge', 'mirror', 'dryer'],
  arcSegments: 24,
};
