/**
 * 놓아봄 엔진의 데이터 모델.
 *
 * 좌표계: 방의 왼쪽 위 모서리가 원점, x는 오른쪽, y는 아래쪽, 단위는 cm.
 * 방은 (0,0)–(width,depth) 직사각형이다.
 */

export type Wall = 'top' | 'right' | 'bottom' | 'left';

/** 벽 위의 구간. offset은 top·bottom 벽이면 왼쪽 끝에서, left·right 벽이면 위쪽 끝에서 잰다. */
export interface WallSpan {
  wall: Wall;
  offset: number;
  length: number;
}

export interface RoomWindow extends WallSpan {
  /** 바닥에서 창 아래까지(cm). */
  sill?: number;
}
export interface Outlet extends WallSpan {
  /** 바닥에서 콘센트 중앙까지(cm). */
  height: number;
  warn?: boolean;
}
export interface BlockedWall extends WallSpan {
  name?: string;
}

export interface RoomDoor extends WallSpan {
  id: string;
  /** 경첩이 구간의 어느 끝에 있는지. start = offset 쪽 끝. */
  hinge: 'start' | 'end';
  /** 방 안쪽으로 열리면 'in', 바깥으로 열리면 'out'(방 안에 회전 영역이 생기지 않음). */
  swing: 'in' | 'out';
}

export interface Interior {
  wallpaper?: 'linen' | 'sage' | 'mist' | 'rose' | 'clay' | 'slate';
  flooring?: 'oak' | 'birch' | 'walnut' | 'ash';
  light?: 'warm' | 'neutral' | 'cool' | 'sunset';
  brightness?: number;
}

export interface Fixture {
  kind?: 'column' | 'closet' | 'wall' | 'fixed';
  height?: number;
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
}

/**
 * 값이 어디서 왔는지(기획서 7-1). 오차 반폭은 criteria의 sizeTolerance·posTolerance에서 정한다.
 * measured: 줄자로 잰 값, typed: 직접 입력, product: 상품 외경, scan: AR 추정, spec: 기본 규격 추정.
 */
export type SizeSource = 'measured' | 'typed' | 'product' | 'scan' | 'spec';
/** 위치의 출처. eyeball: 끌어서 대충 놓은 자리, planned: 바꿔본 방에서 옮긴 자리(사용자가 정한 계획이라 오차 없음). */
export type PosSource = 'measured' | 'scan' | 'eyeball' | 'planned';

export interface FurnitureSources {
  width?: SizeSource;
  depth?: SizeSource;
  pos?: PosSource;
}

export interface RoomSources {
  /** 방 가로·세로. */
  size?: SizeSource;
  /** 방문·창문 위치와 폭. */
  openings?: PosSource;
}

/** 책상에 딸린 의자(기획서 8-2, 10-2). 없으면 criteria의 기본값. */
export interface ChairSpec {
  /** 의자 폭(cm). */
  width?: number;
  /** 넣었을 때 책상 앞면 밖으로 나오는 길이(cm). */
  inReach?: number;
  /** 뺐을 때 책상 앞면에서 의자 뒤 끝까지(cm). */
  outReach?: number;
  /** 의자 앞뒤 길이(cm). */
  depth?: number;
}

export interface Room {
  width: number;
  depth: number;
  doors: RoomDoor[];
  src?: RoomSources;
  windows?: RoomWindow[];
  outlets?: Outlet[];
  /** 라디에이터·콘센트 앞처럼 가구 등면을 붙이면 안 되는 벽 구간. */
  blockedWalls?: BlockedWall[];
  /** 붙박이장처럼 바닥을 차지하는 고정 요소. */
  fixtures?: Fixture[];
  interior?: Interior;
}

export type FurnitureKind = 'bed' | 'desk' | 'wardrobe' | 'sofa' | 'table' | 'tvstand' | 'bookshelf' | 'nightstand' | 'chair'
  | 'dresser' | 'hanger' | 'vanity' | 'fridge' | 'washer' | 'purifier' | 'mirror' | 'dryer' | 'cart' | 'piano' | 'dining' | 'bench' | 'custom';
export type FurnitureTone = 'cream' | 'sage' | 'peach' | 'walnut';

/**
 * 회전은 시계 방향. 0이면 가구의 등이 위쪽(top 벽 쪽)에 있고 앞면이 아래(+y)를 본다.
 * 90: 등이 오른쪽, 앞면이 왼쪽. 180: 등이 아래쪽, 앞면이 위. 270: 등이 왼쪽, 앞면이 오른쪽.
 */
export type Rotation = 0 | 90 | 180 | 270;

export interface Furniture {
  id: string;
  kind: FurnitureKind;
  /** 가구별 색상. 지정하지 않으면 기본 마감을 따른다. */
  tone?: FurnitureTone;
  /** 화면과 문장에 쓰는 이름. 없으면 종류 이름을 쓴다. */
  name?: string;
  /** 등면을 따라 잰 폭(cm). 침대는 머리 쪽 폭. */
  width: number;
  /** 등에서 앞면까지 깊이(cm). 침대는 길이. */
  depth: number;
  /** 회전을 반영한 바닥 영역(축 정렬 사각형)의 왼쪽 위 모서리. */
  x: number;
  y: number;
  rotation: Rotation;
  /** 옷장 문 종류. 기본은 여닫이. */
  doorType?: 'hinged' | 'sliding';
  /** 잠근 가구. 직접 옮기거나 돌리거나 뺄 수 없고, 추천·자리 찾기에서도 움직이지 않는다. */
  locked?: boolean;
  /** 사용자가 가진 가구(크기 고정). */
  owned?: boolean;
  /** 여닫이 옷장 문짝 수(1~4). 없으면 폭으로 정한다(singleLeafMaxWidth 이하 1짝, 넘으면 2짝). */
  leaves?: number;
  /** 문짝이 하나일 때 경첩 쪽(등을 보고 섰을 때가 아니라 앞에서 본 왼쪽/오른쪽). 기본 왼쪽. */
  hinge?: 'left' | 'right';
  /** 책상 의자. */
  chair?: ChairSpec;
  /** 높이(cm). 창 가림 판단에 쓴다. */
  height?: number;
  /** 새로 살 가구: 사용자가 직접 넣은 제품 후보(최대 3개, 기획서 9-3). 같은 자리에서 비교한다. */
  candidates?: ProductCandidate[];
  /** 값의 출처. 없으면 크기는 직접 입력, 위치는 끌어서 놓은 자리로 본다. */
  src?: FurnitureSources;
}

export interface Layout {
  furniture: Furniture[];
}

export interface Point {
  x: number;
  y: number;
}

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** 볼록 다각형(꼭짓점 순서대로). 사각형과 부채꼴을 모두 이것으로 다룬다. */
export type Polygon = Point[];

export type ClearanceKind = 'chair' | 'wardrobeDoor' | 'wardrobeFront' | 'roomDoor';

/** 가구나 방문을 쓰는 데 필요한 동작 공간. */
/** 제품 후보: 상세 페이지의 바깥 치수와 문 구성. */
export interface ProductCandidate {
  label: string;
  width: number;
  depth: number;
  doorType?: 'hinged' | 'sliding';
  /** 여닫이 문짝 수(1~4). */
  leaves?: number;
}

export interface Clearance {
  kind: ClearanceKind;
  /** 이 공간을 가진 가구 id 또는 방문 id. */
  ownerId: string;
  /** 동작 id(Issue.actions와 같은 값). 예: 'chair:desk', 'wardrobeDoor:w:0'. */
  action: string;
  polygon: Polygon;
}

export type Severity = 'conflict' | 'warning';

/**
 * 여섯 판정(기획서 8-1) 중 불편으로 알리는 다섯 가지. 정상은 Evaluation.checks로 따로 준다.
 * collision: 물리적 충돌(빨강 ×) · blocked: 필수 동작 불가(진홍 잠금) · conditional: 조건부 사용(주황 ⇄)
 * tight: 여유 공간 부족(노랑 !) · uncertain: 확인 필요(파랑 ?)
 */
export type Verdict = 'collision' | 'blocked' | 'conditional' | 'tight' | 'uncertain';

export type IssueType =
  | 'collision' // 본체끼리 겹침, 방 밖
  | 'clearance' // 동작(문 열기·의자 빼기)이 막히거나 다른 동작과 함께 할 수 없음
  | 'passage' // 문에서 가구 앞까지 지나갈 길
  | 'tight' // 오차 범위 안이라 판정이 바뀔 수 있음(예전 '빠듯함')
  | 'outlet' // 콘센트 앞 가림
  | 'window' // 높은 가구가 창을 가림
  | 'blockedWall'; // 못 쓰는 벽 구간에 등면을 붙임

/** 동작 하나(의자 빼기, 문짝 하나 열기, 슬라이딩 옷장 앞에 서기). */
export type ActionKind = 'chair' | 'wardrobeDoor' | 'roomDoor' | 'slidingFront';

/** 판정에 쓴 도형(그림·실측 안내용). part: start 넣은 의자, sweep 지나가는 영역, end 끝 상태, min 의자를 책상 밑에서 꺼내기만 할 때. */
export type ShapeRef =
  | { t: 'body'; id: string }
  | { t: 'action'; id: string; part: 'start' | 'sweep' | 'end' | 'min' }
  | { t: 'wall'; skip?: Wall; side?: Wall }
  /** 방문 문틀(문 구간 양 끝). */
  | { t: 'jamb'; id: string; end: 'start' | 'end' };

/** 실측 안내: 결과를 가장 많이 바꾸는 값 하나. */
export interface MeasureAsk {
  /** 가구·방문 id. 방 크기면 'room'. */
  id: string;
  field: 'width' | 'depth' | 'pos' | 'gap' | 'roomWidth' | 'roomDepth' | 'door';
  /** 화면 문장. 예: '옷장 깊이', '경첩부터 의자 옆까지'. */
  label: string;
  /** 다시 재면 줄어드는 범위(cm). */
  gain: number;
}

export interface Issue {
  /** 같은 문제는 배치가 바뀌어도 같은 key를 가진다. 비교에서 해결/새로 생김을 가르는 데 쓴다. */
  key: string;
  type: IssueType;
  /** 여섯 판정 중 하나. */
  verdict: Verdict;
  /** 예전 두 단계(빨강/노랑). collision·blocked는 conflict, 나머지는 warning. */
  severity: Severity;
  /** 관련된 가구·방문·고정 요소 id. */
  ids: string[];
  /** 화면에 보여줄 짧은 문장(해요체, 기준값은 드러내지 않음). */
  message: string;
  /** 자세히 보기: 근거 수치와 기준. */
  detail?: string;
  /** 관련된 동작 id(평면에 칠할 동작 공간). */
  actions?: string[];
  /** 결론을 가른 간격(cm, 명목값). 양수면 여유, 음수면 겹침. */
  gap?: number;
  /** 오차를 반영한 간격 범위(cm). */
  gapRange?: [number, number];
  /** 다시 재 보면 좋은 치수. */
  measure?: string[];
  /** 가장 효과가 큰 실측 하나. */
  ask?: MeasureAsk;
  /** 조건부: 이 상태를 지키면 쓸 수 있다. */
  requires?: { action: string; state: 'in' | 'closed' };
  /** 결론을 가른 두 도형(간격을 잰 곳). */
  between?: [ShapeRef, ShapeRef];
  /** 자리 맞춤: 이 가구가 양옆 사이에 들어가는지. */
  fit?: { id: string; axis: 'x' | 'y' };
}

/** 정상(초록 ✓)으로 확인한 동작 조합. */
export interface Check {
  key: string;
  ids: string[];
  actions: string[];
  message: string;
}

export type PlacementProblem = 'outsideRoom' | 'overlapsFurniture' | 'overlapsFixture';

export interface PlacementCheck {
  ok: boolean;
  problems: { problem: PlacementProblem; otherId?: string }[];
}

export interface Evaluation {
  issues: Issue[];
  /** 서로 가까워 확인했고 통과한 동작 조합(“의자를 빼도 옷장 문이 열려요”). */
  checks: Check[];
  /** 문에서 모든 가구 앞까지 갈 수 있는 길 중 병목이 가장 넓은 길의 폭(cm). 방문 폭은 빼고 잰다. 막혔거나 검사하지 않았으면 null. */
  passageWidth: number | null;
  /** 방문이 없으면 입구 경로를 검사하지 않는다(false). */
  passageChecked: boolean;
  /** 가구가 차지하지 않은 가장 큰 빈 직사각형(10cm 격자). */
  freeFloor: Rect;
}
