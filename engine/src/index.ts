export * from './types.js';
export { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
export {
  KIND_NAMES, HEIGHTS, hasFurnitureDoors, furnitureHeight, furnitureName, footprint, toWorld, accessStrips,
  wallFrame, wallPoint, backContact, doorFrontRect, fixtureRect,
} from './furniture.js';
export {
  actionsOf, actionId, parseActionId, actionWords, chairOf, leafCount, leafLayout, leafAt, sweepTo, roomDoorSwing,
  furnitureClearances, doorClearance, CLEARANCE_KIND,
  type Action, type Swing, type ActionWords, type ResolvedChair,
} from './actions.js';
export { checkPlacement, evaluate, allClearances, issuesByVerdict, type EvaluateOptions } from './evaluate.js';
export {
  gapRange, perturb, paramsFor, bestAsk, sizeSourceOf, posSourceOf, type Param, type GapRange, type Contribution,
} from './uncertainty.js';
export { analyzePassage, type PassageResult, type PassageOptions, type PassageStatus, type PassageTarget, type NarrowSpot } from './passage.js';
export { largestFreeRect } from './freeFloor.js';
export { clampToRoom, snapToWalls } from './snap.js';
export { compareLayouts, diffFurniture, type Comparison, type FurnitureChange } from './compare.js';
export {
  LayoutSession, type LayoutOp, type ApplyResult, type SavedLayout, type SessionSnapshot,
} from './session.js';
export { withJosa, type JosaPair } from './korean.js';
export { closestPoints, polygonsOverlap, rectsOverlap, rectToPolygon, pointRectDistance, signedGap, wallGap, polygonBounds } from './geometry.js';
export {
  recommend, PRIORITY_LABEL,
  type Priority, type SizeChoice, type RecommendItem, type RecommendInput, type RecommendOption, type RecommendResult, type OptionMetrics,
} from './recommend.js';
export { spaceMetrics, unionArea, m2, type SpaceMetrics, type MetricsOptions } from './metrics.js';
export {
  trySizes, compareCandidates, resizeAnchored, resizeForMeasure, sizeChoiceLabel,
  type CandidateComparison, type SizeGuide, type SizeTrial,
} from './sizes.js';
export { issueFigure, type IssueFigure, type DimLine } from './measure.js';
export { readScan, scanPlan, type RoomScan } from './scan.js';
export {
  doorOpening, chairPull, chairAt, type MotionState, type MotionHit, type DoorOpening, type ChairPull,
} from './motion.js';
export { shapeOf } from './evaluate.js';
export {
  minimalMoves, moveGhost, type MoveCandidate, type MoveSearch, type MoveTrial, type MoveOptions, type MoveDirection,
} from './moves.js';
export { stageFurniture } from './batch.js';
