/**
 * 판정 기준값 (기획서 6-2). 모두 잠정값이며, 출처를 확보하면 이 파일만 고친다.
 */
export interface Criteria {
  /** 통로 최소 폭(cm). */
  passageWidth: number;
  /** 책상 앞 의자 빼는 공간: 앞쪽 깊이와 폭(cm). 폭은 책상 가운데에 맞춘다. */
  chairDepth: number;
  chairWidth: number;
  /** 슬라이딩 옷장 앞 공간 깊이(cm). */
  slidingFrontDepth: number;
  /** 이 폭(cm) 이하인 여닫이 옷장은 문짝 1개, 넘으면 2개로 본다. */
  singleLeafMaxWidth: number;
  /** 여유가 이 값(cm)보다 작으면 빠듯함으로 표시. 줄자 실측 오차(±2~3cm) 감안. */
  tightGap: number;
  /** 등면이 벽에서 이 거리(cm) 안이면 벽에 붙은 것으로 본다. */
  wallContact: number;
  /** 판정 격자 한 칸(cm). */
  gridCell: number;
  /** 창을 가리면 경고하는 높은 가구 종류. */
  tallKinds: readonly string[];
  /** 부채꼴(문 회전 영역)을 다각형으로 바꿀 때 쓰는 선분 수. */
  arcSegments: number;
}

export const DEFAULT_CRITERIA: Criteria = {
  passageWidth: 60,
  chairDepth: 70,
  chairWidth: 60,
  slidingFrontDepth: 50,
  singleLeafMaxWidth: 60,
  tightGap: 5,
  wallContact: 5,
  gridCell: 10,
  tallKinds: ['wardrobe'],
  arcSegments: 12,
};
