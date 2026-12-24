/** 四套风格：每套同时决定 3D 材质、灯光氛围与界面配色 */
export type ThemeId = 'tanmu' | 'xuanzhi' | 'qingci' | 'jinqi';
export type PieceSet = 'classic' | 'figure';

export interface SideLook {
  /** 棋子主体 / 刻字 / 描边环 */
  body: string; ink: string; ring: string;
  rough: number; metal: number; coat: number;
  /** 立体棋子：主色、金属饰件、浅色部位（面部、兽身） */
  main: string; trim: string; flesh: string; trimMetal: number;
}

export interface Theme {
  id: ThemeId; name: string; note: string;
  board: {
    kind: 'wood' | 'paper' | 'glaze' | 'lacquer';
    base: string; dark: string; line: string; lineMetal: number;
    frame: string; frameDark: string; rough: number; coat: number;
  };
  table: { kind: 'wood' | 'felt' | 'stone' | 'silk'; base: string; dark: string; rough: number };
  gobo: 'lattice' | 'bamboo' | 'water' | 'lantern';
  light: { key: string; keyI: number; fill: string; fillI: number; env: number; envTop: string; envBottom: string; exposure: number };
  fog: string;
  red: SideLook; black: SideLook;
  marker: string; danger: string;
  /** 注入到 :root 的界面变量 */
  css: Record<string, string>;
}

export const THEMES: Theme[] = [
  {
    id: 'tanmu', name: '檀木', note: '花窗日影，黄杨棋子',
    board: { kind: 'wood', base: '#d9a55f', dark: '#a86c30', line: '#3d1c0c', lineMetal: 0, frame: '#6b3318', frameDark: '#3c1a0c', rough: 0.5, coat: 0.35 },
    table: { kind: 'wood', base: '#5a2c1b', dark: '#2d130b', rough: 0.55 },
    gobo: 'lattice',
    light: { key: '#ffe3b8', keyI: 520, fill: '#9fb4d8', fillI: 0.5, env: 0.55, envTop: '#fff0da', envBottom: '#5b3a26', exposure: 1.0 },
    fog: '#2a130b',
    red: { body: '#e6bd80', ink: '#b3160f', ring: '#b3160f', rough: 0.42, metal: 0, coat: 0.5, main: '#b0261a', trim: '#e2b04a', flesh: '#f0d3a8', trimMetal: 0.85 },
    black: { body: '#e6bd80', ink: '#17130f', ring: '#17130f', rough: 0.42, metal: 0, coat: 0.5, main: '#33475f', trim: '#cfd3d6', flesh: '#cdbb9f', trimMetal: 0.85 },
    marker: '#2f7d4f', danger: '#d3261a',
    css: {
      '--ground': '#2a130b', '--panel': 'rgba(52,24,14,.86)', '--panel-2': 'rgba(255,226,182,.08)', '--ink': '#fbeed8', '--ink-2': '#d5b894',
      '--line': 'rgba(255,220,170,.2)', '--accent': '#c8331f', '--accent-ink': '#fff6e8', '--trim': '#e3b45c', '--paper': '#efd6a6', '--paper-ink': '#3a1a0c', '--scheme': 'dark',
    },
  },
  {
    id: 'xuanzhi', name: '宣纸', note: '竹影水墨，印石棋子',
    board: { kind: 'paper', base: '#f3ecdc', dark: '#d9ccb2', line: '#2a2723', lineMetal: 0, frame: '#8b8478', frameDark: '#57524a', rough: 0.95, coat: 0 },
    table: { kind: 'felt', base: '#a9aca4', dark: '#858a83', rough: 1 },
    gobo: 'bamboo',
    light: { key: '#fff8ec', keyI: 560, fill: '#cfdcea', fillI: 0.5, env: 0.5, envTop: '#ffffff', envBottom: '#a8a59c', exposure: 1.0 },
    fog: '#b9bbb4',
    red: { body: '#b93a2b', ink: '#fbeee0', ring: '#f1d3bf', rough: 0.35, metal: 0, coat: 0.6, main: '#bd3626', trim: '#f0e3cd', flesh: '#f6eee0', trimMetal: 0.05 },
    black: { body: '#34363a', ink: '#f1efe8', ring: '#a9aaa8', rough: 0.4, metal: 0, coat: 0.5, main: '#3a4047', trim: '#d6d5cd', flesh: '#b9b9b4', trimMetal: 0.05 },
    marker: '#4d7a63', danger: '#c02a1c',
    css: {
      '--ground': '#b9bbb4', '--panel': 'rgba(250,247,239,.92)', '--panel-2': 'rgba(42,39,35,.06)', '--ink': '#262420', '--ink-2': '#6a655b',
      '--line': 'rgba(42,39,35,.18)', '--accent': '#b5301f', '--accent-ink': '#fff8ee', '--trim': '#8a4b2e', '--paper': '#fffdf6', '--paper-ink': '#262420', '--scheme': 'light',
    },
  },
  {
    id: 'qingci', name: '青瓷', note: '水光潋滟，玛瑙对碧玉',
    board: { kind: 'glaze', base: '#b4d3c4', dark: '#7fae9c', line: '#1f4d45', lineMetal: 0, frame: '#dfe9e0', frameDark: '#9dbbb0', rough: 0.18, coat: 1 },
    table: { kind: 'stone', base: '#2f5f5a', dark: '#1c403e', rough: 0.4 },
    gobo: 'water',
    light: { key: '#f4fff8', keyI: 500, fill: '#9fd8d0', fillI: 0.7, env: 0.8, envTop: '#f2fffb', envBottom: '#2c5c58', exposure: 1.0 },
    fog: '#1b3f3d',
    red: { body: '#c4492f', ink: '#fff0dc', ring: '#f7c9a0', rough: 0.16, metal: 0, coat: 1, main: '#c23f27', trim: '#f3d9a4', flesh: '#fbeadb', trimMetal: 0.5 },
    black: { body: '#17594c', ink: '#e8fff2', ring: '#8fd0b6', rough: 0.16, metal: 0, coat: 1, main: '#176152', trim: '#cdeedb', flesh: '#b5d9c6', trimMetal: 0.4 },
    marker: '#d8f5a2', danger: '#ff5a3c',
    css: {
      '--ground': '#1b3f3d', '--panel': 'rgba(20,54,52,.88)', '--panel-2': 'rgba(214,244,230,.09)', '--ink': '#eefaf2', '--ink-2': '#a9cfc1',
      '--line': 'rgba(206,240,224,.2)', '--accent': '#c9482d', '--accent-ink': '#fff5ea', '--trim': '#c9e8b4', '--paper': '#d9ebe0', '--paper-ink': '#12352f', '--scheme': 'dark',
    },
  },
  {
    id: 'jinqi', name: '金漆', note: '灯下描金，朱漆与玄铁',
    board: { kind: 'lacquer', base: '#2b0d0d', dark: '#140505', line: '#e6b95a', lineMetal: 1, frame: '#8f1a14', frameDark: '#4b0b09', rough: 0.22, coat: 1 },
    table: { kind: 'silk', base: '#651511', dark: '#3a0a09', rough: 0.7 },
    gobo: 'lantern',
    light: { key: '#ffcf94', keyI: 620, fill: '#e06a4a', fillI: 0.5, env: 0.55, envTop: '#ffd9a6', envBottom: '#4a0f0c', exposure: 1.08 },
    fog: '#2c0706',
    red: { body: '#c22a1c', ink: '#ffdf94', ring: '#e8b958', rough: 0.24, metal: 0.05, coat: 1, main: '#c9291b', trim: '#f2c25c', flesh: '#f7dcb2', trimMetal: 1 },
    black: { body: '#30343c', ink: '#f3e7c8', ring: '#c0a878', rough: 0.3, metal: 0.55, coat: 0.7, main: '#3d4f6b', trim: '#dcd8c8', flesh: '#c9bfae', trimMetal: 1 },
    marker: '#ffd97a', danger: '#ff4a2c',
    css: {
      '--ground': '#2c0706', '--panel': 'rgba(58,11,9,.88)', '--panel-2': 'rgba(255,214,140,.09)', '--ink': '#fff0d6', '--ink-2': '#e0b48c',
      '--line': 'rgba(240,190,100,.28)', '--accent': '#e0a93f', '--accent-ink': '#3a0b09', '--trim': '#f0c462', '--paper': '#f3dcae', '--paper-ink': '#4b0b09', '--scheme': 'dark',
    },
  },
];
export const themeById = (id: string) => THEMES.find(t => t.id === id) ?? THEMES[0];
