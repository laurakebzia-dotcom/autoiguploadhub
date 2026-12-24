export type StudioTabId = 'studio' | 'telegram' | 'jobs' | 'export' | 'guide';

export type PresetId =
  | 'kinetic-title'
  | 'countdown-reels'
  | 'logo-reveal'
  | 'metric-card'
  | 'lower-third';

export interface CompositionSpec {
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
}

export interface ValidationResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  imports: string[];
  stats: {
    bytes: number;
    lines: number;
  };
}

export interface RenderJob {
  id: string;
  title: string;
  source: 'studio' | 'telegram';
  status: 'queued' | 'rendering' | 'completed' | 'failed';
  width: number;
  height: number;
  fps: number;
  durationInFrames: number;
  code: string;
  sizeBytes?: number;
  durationMs?: number;
  sentToTelegram: boolean;
  error?: string;
  createdAt: string;
  updatedAt: string;
}

export interface AnimationProps {
  headline: string;
  subline: string;
  accentColor: string;
  bgStart: string;
  bgEnd: string;
  metricValue: number;
  metricUnit: string;
}

export interface AnimationPreset {
  id: PresetId;
  name: string;
  description: string;
  defaultSpec: CompositionSpec;
  defaultProps: AnimationProps;
  buildCode: (props: AnimationProps) => string;
}

export interface GeneratedFile {
  path: string;
  language: string;
  title: string;
  description: string;
  content: string;
}
