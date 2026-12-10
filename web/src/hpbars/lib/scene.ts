import { withBase } from "../../lib/baseUrl";
import sceneJson from "./scene.json";

export interface DigitFontMetrics {
  y: number;
  h: number;
  base: number;
  x: number[];
  adv: number[];
  boxBase: number;
}

export interface DigitWordMetrics {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  base: number;
  ink: [number, number, number];
  adv: number;
}

export interface DigitSheetMeta {
  size: number;
  pad: number;
  w: number;
  h: number;
  fonts: Record<string, DigitFontMetrics>;
  word?: DigitWordMetrics;
  file: string;
}

export interface SceneBatch {
  kind: "opaque" | "emissive" | "alphatest" | "overlay" | "glass";
  first: number;
  count: number;
  two: boolean;
  tex: string;
  tex2: string | null;
  tint: [number, number, number];
  tint2: [number, number, number] | null;
}

export interface SceneEnv {
  spec: string;
  specSize: number;
  specLevels: number;
  sh: number[];
  key: { dir: number[]; color: number[] };
  exposure: number;
  keyGain: number;
  rim?: number;
  keyDiffuse?: number;
  rimColor?: number[];
  gloss?: number;
  roughMin?: number;
}

export interface SceneHero {
  vertexCount: number;
  indexCount: number;
  indexType: string;
  indexOffset: number;
  bboxMin: number[];
  bboxMax: number[];
  cull: boolean;
  submeshes: Array<{ material: string; first: number; count: number }>;
  headTop: number;
  height: number;
  file: string;
  materials: Record<string, { color: string; normal: string; orm: string }>;
  pos?: number[];
  radius: number;
  yaw?: number;
}

export interface SceneSpot {
  name: string;
  env: SceneEnv;
  heroYaw: number;
  shadow: { file: string; center: number[]; size: number[]; strength: number };
  poster: { w: number; h: number; at: number[]; pxPerBarPx: number; file: string };
  world: {
    file: string;
    vertexCount: number;
    indexCount: number;
    uvStep: number;
    posK: number;
    posReach: number;
    batches: SceneBatch[];
    light: { file: string; white: number; emissive: number; glass: number };
    limit?: { yaw: number; pitch0: number; pitchStep: number; dist: number[][] };
    exposure: number;
  };
}

export interface HpSceneData {
  dir: string;
  tone: number[];
  digits: DigitSheetMeta;
  hero: SceneHero;
  spots: SceneSpot[];
  bar: { scale: [number, number]; anchor: [number, number]; at: [number, number, number] };
  camera: {
    fov: number;
    yawFromHero: number;
    pitch: number;
    dist: number;
    min: number;
    max: number;
    far: number;
    pitchMin: number;
    pitchMax: number;
    focus: [number, number];
    chest: number;
    barFocus: number;
    yaw?: number;
  };
}

const rawScene = sceneJson as unknown as HpSceneData;

export const HP_SCENE: HpSceneData = {
  ...rawScene,
  dir: withBase(rawScene.dir),
};
