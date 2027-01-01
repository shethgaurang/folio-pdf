export type ToolType =
  | 'select'
  | 'editText'
  | 'text'
  | 'draw'
  | 'highlight'
  | 'rect'
  | 'ellipse'
  | 'line'
  | 'arrow'
  | 'whiteout'
  | 'redact'
  | 'stamp'
  | 'note'
  | 'formText'
  | 'formCheck'
  | 'image'
  | 'sign';

export interface EditableTextBlock {
  id: string;
  text: string;
  x: number; // 0..1 normalized to displayed (rotated) page
  y: number;
  w: number;
  h: number;
  fontSize: number; // PDF points
  fontFamily: FontFamilyKey;
  bold: boolean;
  italic: boolean;
  color: string;
  bgColor: string;
}

export type FontFamilyKey = 'Helvetica' | 'TimesRoman' | 'Courier';

export type BlankPageStyle = 'blank' | 'lined' | 'grid' | 'dots';

export type DocTemplateType =
  | 'blank'
  | 'lined'
  | 'grid'
  | 'dots'
  | 'invoice'
  | 'resume'
  | 'letter'
  | 'notes';

export type PageSizeKey = 'a4' | 'letter' | 'legal' | 'a5';

export interface NormalizedPoint {
  x: number; // 0..1 relative to displayed (rotated) page width
  y: number; // 0..1 relative to displayed (rotated) page height
}

export interface BaseAnnotation {
  id: string;
  x: number; // 0..1
  y: number; // 0..1
  w: number; // 0..1
  h: number; // 0..1
  opacity: number; // 0..1
  zIndex: number;
}

export interface TextAnnotation extends BaseAnnotation {
  type: 'text';
  text: string;
  fontSize: number; // in PDF points
  fontFamily: FontFamilyKey;
  bold: boolean;
  italic: boolean;
  color: string;
  backgroundColor?: string;
  align: 'left' | 'center' | 'right';
  // Present when editing/replacing existing embedded PDF text
  sourceBlockId?: string;
  originalText?: string;
  coverRect?: {
    x: number;
    y: number;
    w: number;
    h: number;
    bgColor: string;
  };
}

export interface DrawAnnotation extends BaseAnnotation {
  type: 'draw' | 'highlight';
  points: NormalizedPoint[]; // relative to page (0..1)
  color: string;
  strokeWidth: number; // PDF points
}

export interface ShapeAnnotation extends BaseAnnotation {
  type: 'rect' | 'ellipse' | 'line' | 'arrow' | 'whiteout' | 'redact';
  strokeColor: string;
  fillColor?: string;
  strokeWidth: number;
  startPoint?: NormalizedPoint;
  endPoint?: NormalizedPoint;
}

export interface ImageAnnotation extends BaseAnnotation {
  type: 'image' | 'signature';
  dataUrl: string;
  mimeType: 'image/png' | 'image/jpeg';
  signerName?: string;
  signedAt?: string;
  showVerifiedBadge?: boolean;
}

export interface StampAnnotation extends BaseAnnotation {
  type: 'stamp';
  label: string;
  color: string;
  subtext?: string;
}

export interface NoteAnnotation extends BaseAnnotation {
  type: 'note';
  text: string;
  color: string;
  author: string;
  createdAt: string;
  resolved?: boolean;
}

export interface FormTextAnnotation extends BaseAnnotation {
  type: 'formText';
  fieldName: string;
  value: string;
  placeholder: string;
  fontSize: number;
  color: string;
}

export interface FormCheckAnnotation extends BaseAnnotation {
  type: 'formCheck';
  fieldName: string;
  checked: boolean;
  label?: string;
}

export type AnnotationItem =
  | TextAnnotation
  | DrawAnnotation
  | ShapeAnnotation
  | ImageAnnotation
  | StampAnnotation
  | NoteAnnotation
  | FormTextAnnotation
  | FormCheckAnnotation;

export interface OcrWord {
  text: string;
  confidence: number;
  bbox: { x0: number; y0: number; x1: number; y1: number }; // normalized 0..1
}

export interface OcrPageResult {
  pageId: string;
  text: string;
  confidence: number;
  words: OcrWord[];
  language: string;
  completedAt: string;
}

export interface PageModel {
  id: string;
  sourceId: string; // key in sources map, or '__blank__', or '__image__'
  sourcePageIndex: number;
  width: number; // unrotated PDF points
  height: number; // unrotated PDF points
  baseRotation: number; // 0 | 90 | 180 | 270
  userRotation: number; // 0 | 90 | 180 | 270
  blankStyle?: BlankPageStyle;
  bgColor?: string;
  imageDataUrl?: string;
  imageMime?: 'image/png' | 'image/jpeg';
  annotations: AnnotationItem[];
  label?: string;
}

export interface PdfMetadata {
  title: string;
  author: string;
  subject: string;
  keywords: string;
}

export interface SavedSignature {
  id: string;
  name: string;
  dataUrl: string;
  createdAt: string;
}

export interface ExportOptions {
  filename: string;
  flattenForms: boolean;
  includeOcrLayer: boolean;
  includeNotesAsStamps: boolean;
  pageRange: string; // empty = all
  watermarkEnabled: boolean;
  watermarkText: string;
  watermarkColor: string;
  watermarkOpacity: number;
  watermarkSize: number;
  headerFooterEnabled: boolean;
  headerText: string;
  footerText: string;
  showPageNumbers: boolean;
  pageNumberPos: 'bottom-center' | 'bottom-right' | 'top-right';
  metadata: PdfMetadata;
}

export interface ToastMessage {
  id: string;
  kind: 'success' | 'error' | 'info';
  text: string;
}

export interface DocSnapshot {
  pages: PageModel[];
  currentPageId: string | null;
}

export interface ExternalPdfPageThumb {
  pageIndex: number;
  dataUrl: string;
  width: number;
  height: number;
}
