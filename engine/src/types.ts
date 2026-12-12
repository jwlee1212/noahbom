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

export interface RoomDoor extends WallSpan {
  id: string;
  /** 경첩이 구간의 어느 끝에 있는지. start = offset 쪽 끝. */
  hinge: 'start' | 'end';
  /** 방 안쪽으로 열리면 'in', 바깥으로 열리면 'out'(방 안에 회전 영역이 생기지 않음). */
  swing: 'in' | 'out';
}

export interface Fixture {
  id: string;
  name: string;
  x: number;
  y: number;
  width: number;
  depth: number;
}

export interface Room {
  width: number;
  depth: number;
  doors: RoomDoor[];
  windows?: WallSpan[];
  /** 라디에이터·콘센트 앞처럼 가구 등면을 붙이면 안 되는 벽 구간. */
  blockedWalls?: WallSpan[];
  /** 붙박이장처럼 바닥을 차지하는 고정 요소. */
  fixtures?: Fixture[];
}

export type FurnitureKind = 'bed' | 'desk' | 'wardrobe';

/**
 * 회전은 시계 방향. 0이면 가구의 등이 위쪽(top 벽 쪽)에 있고 앞면이 아래(+y)를 본다.
 * 90: 등이 오른쪽, 앞면이 왼쪽. 180: 등이 아래쪽, 앞면이 위. 270: 등이 왼쪽, 앞면이 오른쪽.
 */
export type Rotation = 0 | 90 | 180 | 270;

export interface Furniture {
  id: string;
  kind: FurnitureKind;
  /** 화면과 문장에 쓰는 이름. 없으면 종류 이름(침대·책상·옷장)을 쓴다. */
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
export interface Clearance {
  kind: ClearanceKind;
  /** 이 공간을 가진 가구 id 또는 방문 id. */
  ownerId: string;
  polygon: Polygon;
}

export type Severity = 'conflict' | 'warning';

export type IssueType =
  | 'clearance' // 동작 공간이 다른 가구·동작 공간·벽과 겹침
  | 'passage' // 문에서 가구 앞까지 지나갈 길이 없음
  | 'tight' // 여유가 빠듯함
  | 'window' // 높은 가구가 창을 가림
  | 'blockedWall'; // 못 쓰는 벽 구간에 등면을 붙임

export interface Issue {
  /** 같은 문제는 배치가 바뀌어도 같은 key를 가진다. 비교에서 해결/새로 생김을 가르는 데 쓴다. */
  key: string;
  type: IssueType;
  severity: Severity;
  /** 관련된 가구·방문·고정 요소 id. */
  ids: string[];
  /** 화면에 보여줄 짧은 문장(해요체, 기준값은 드러내지 않음). */
  message: string;
  /** 빠듯한 경우 실제 여유(cm). */
  gap?: number;
  /** 다시 재 보면 좋은 치수. */
  measure?: string[];
}

export type PlacementProblem = 'outsideRoom' | 'overlapsFurniture' | 'overlapsFixture';

export interface PlacementCheck {
  ok: boolean;
  problems: { problem: PlacementProblem; otherId?: string }[];
}

export interface Evaluation {
  issues: Issue[];
  /** 문에서 모든 가구 앞까지 갈 수 있는 가장 넓은 통로 폭(5cm 단위). 길이 없으면 null. */
  passageWidth: number | null;
  /** 가구가 차지하지 않은 가장 큰 빈 직사각형(10cm 격자). */
  freeFloor: Rect;
}
