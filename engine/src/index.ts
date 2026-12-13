export * from './types.js';
export { DEFAULT_CRITERIA, type Criteria } from './criteria.js';
export {
  KIND_NAMES, furnitureName, footprint, toWorld, furnitureClearances, doorClearance, accessStrips,
  wallFrame, wallPoint, backContact, doorFrontRect,
} from './furniture.js';
export { checkPlacement, evaluate, allClearances, fixtureRect } from './evaluate.js';
export { analyzePassage, type PassageResult, type PassageOptions, type NarrowSpot } from './passage.js';
export { largestFreeRect } from './freeFloor.js';
export { clampToRoom, snapToWalls } from './snap.js';
export { compareLayouts, diffFurniture, type Comparison, type FurnitureChange } from './compare.js';
export {
  LayoutSession, type LayoutOp, type ApplyResult, type SavedLayout, type SessionSnapshot,
} from './session.js';
export { withJosa, type JosaPair } from './korean.js';
export { closestPoints, polygonsOverlap, rectsOverlap, rectToPolygon, pointRectDistance } from './geometry.js';
export {
  recommend, PRIORITY_LABEL,
  type Priority, type SizeChoice, type RecommendItem, type RecommendInput, type RecommendOption, type RecommendResult, type OptionMetrics,
} from './recommend.js';
export { trySizes, resizeAnchored, resizeForMeasure, sizeChoiceLabel, type SizeGuide, type SizeTrial } from './sizes.js';
export { issueFigure, type IssueFigure, type DimLine } from './measure.js';
export { readScan, scanPlan, type RoomScan } from './scan.js';
