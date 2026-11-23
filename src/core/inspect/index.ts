export { splitSelectorList, specificityOf, compareSpecificity, type Specificity } from './selectors';
export {
  collectStyleRules,
  scanMatchingRules,
  matchingRules,
  inlineStyleEntry,
  safeMatches,
  sourceLabel,
  DEFAULT_LIMITS,
  type Decl,
  type RuleEntry,
  type RuleScan,
  type RuleSource,
  type ScanLimits,
} from './rules';
export { scanCssVariables, type VarDeclaration, type VarReport, type VarScan } from './variables';
export {
  parseColor,
  formatColor,
  colorIn,
  nextColorFormat,
  rgbToHsl,
  hslToRgb,
  COLOR_FORMATS,
  type ColorFormat,
  type Rgba,
} from './colors';
export { captureLayoutFacts, measureGapBands, type GapBand, type LayoutFacts } from './spacing';
