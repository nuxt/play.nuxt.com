// The editor themes "Preferences: Color Theme" offers next to "Match the Playground".
// codelet derives a theme's chrome (panel, borders, muted text, accent) from its
// background and text color, so each one is the palette's own background, text,
// selection and token colors. rangi tokenizes a Vue template's tags as `var`, its
// attributes as `class` and its directives as `kwd`. The selection is each palette's
// own, opaque, and picked to stay visible over the active line.
import { fromRangi, rangiThemes } from 'codelet/themes'
import type { Theme } from 'codelet/workbench'

type Tokens = Parameters<typeof fromRangi>[0]['tokens']

const define = (name: string, scheme: 'light' | 'dark', bg: string, fg: string, selection: string, tokens: Tokens): Theme =>
  ({ ...fromRangi({ name, scheme, bg, fg, tokens }), selection })

// codelet appends alpha to some colors (`${bg}d9`), so a background has to be 6-digit hex.
const github = (name: string, bg: string, selection: string): Theme => ({ ...rangiThemes.find(t => t.name === name)!, bg, selection })

export const editorThemes: Theme[] = [
  github('GitHub Light', '#ffffff', '#b6d7ff'),
  github('GitHub Dark', '#161b22', '#264f78'),
  // One Dark Pro's VS Code theme: its selection (#67769660) made opaque over the
  // background, and its widgets (the palette, popovers) a shade darker than the editor.
  { ...define('One Dark Pro', 'dark', '#282c34', '#abb2bf', '#404859', {
    kwd: '#c678dd', class: '#d19a66', cmnt: '#7f848e', str: '#98c379', num: '#d19a66', bool: '#d19a66', func: '#61afef',
    type: '#e5c07b', var: '#e06c75', oper: '#abb2bf', section: '#e06c75', esc: '#56b6c2', insert: '#98c379', deleted: '#e06c75', err: '#e06c75'
  }), panel: '#21252b' },
  define('Dracula', 'dark', '#282a36', '#f8f8f2', '#44475a', {
    kwd: '#ff79c6', class: '#50fa7b', cmnt: '#6272a4', str: '#f1fa8c', num: '#bd93f9', bool: '#bd93f9', func: '#50fa7b',
    type: '#8be9fd', var: '#ff79c6', oper: '#ff79c6', section: '#bd93f9', esc: '#ff79c6', insert: '#50fa7b', deleted: '#ff5555', err: '#ff5555'
  }),
  define('Nord', 'dark', '#2e3440', '#d8dee9', '#434c5e', {
    kwd: '#81a1c1', class: '#8fbcbb', cmnt: '#616e88', str: '#a3be8c', num: '#b48ead', bool: '#81a1c1', func: '#88c0d0',
    type: '#8fbcbb', var: '#81a1c1', oper: '#81a1c1', section: '#88c0d0', esc: '#ebcb8b', insert: '#a3be8c', deleted: '#bf616a', err: '#bf616a'
  }),
  define('Solarized Light', 'light', '#fdf6e3', '#657b83', '#e3dbc3', {
    kwd: '#859900', class: '#b58900', cmnt: '#93a1a1', str: '#2aa198', num: '#d33682', bool: '#b58900', func: '#268bd2',
    type: '#cb4b16', var: '#268bd2', oper: '#859900', section: '#b58900', esc: '#dc322f', insert: '#859900', deleted: '#dc322f', err: '#dc322f'
  }),
  define('Solarized Dark', 'dark', '#002b36', '#839496', '#274642', {
    kwd: '#859900', class: '#93a1a1', cmnt: '#586e75', str: '#2aa198', num: '#d33682', bool: '#b58900', func: '#268bd2',
    type: '#cb4b16', var: '#268bd2', oper: '#859900', section: '#b58900', esc: '#dc322f', insert: '#859900', deleted: '#dc322f', err: '#dc322f'
  }),
  define('Tokyo Night', 'dark', '#1a1b26', '#a9b1d6', '#283457', {
    kwd: '#bb9af7', class: '#bb9af7', cmnt: '#565f89', str: '#9ece6a', num: '#ff9e64', bool: '#ff9e64', func: '#7aa2f7',
    type: '#2ac3de', var: '#f7768e', oper: '#89ddff', section: '#7aa2f7', esc: '#89ddff', insert: '#9ece6a', deleted: '#f7768e', err: '#f7768e'
  }),
  define('Catppuccin Latte', 'light', '#eff1f5', '#4c4f69', '#ccd0da', {
    kwd: '#8839ef', class: '#df8e1d', cmnt: '#7c7f93', str: '#40a02b', num: '#fe640b', bool: '#fe640b', func: '#1e66f5',
    type: '#df8e1d', var: '#1e66f5', oper: '#04a5e5', section: '#d20f39', esc: '#ea76cb', insert: '#40a02b', deleted: '#d20f39', err: '#d20f39'
  }),
  define('Catppuccin Mocha', 'dark', '#1e1e2e', '#cdd6f4', '#45475a', {
    kwd: '#cba6f7', class: '#f9e2af', cmnt: '#9399b2', str: '#a6e3a1', num: '#fab387', bool: '#fab387', func: '#89b4fa',
    type: '#f9e2af', var: '#89b4fa', oper: '#89dceb', section: '#f38ba8', esc: '#f5c2e7', insert: '#a6e3a1', deleted: '#f38ba8', err: '#f38ba8'
  }),
  define('Vitesse Light', 'light', '#ffffff', '#393a34', '#dcdcdc', {
    kwd: '#1e754f', class: '#b07d48', cmnt: '#a0ada0', str: '#b56959', num: '#2f798a', bool: '#1e754f', func: '#59873a',
    type: '#2e8f82', var: '#1e754f', oper: '#ab5959', section: '#1e754f', esc: '#b58451', insert: '#1e754f', deleted: '#ab5959', err: '#ab5959'
  }),
  define('Vitesse Dark', 'dark', '#121212', '#dbd7ca', '#383838', {
    kwd: '#4d9375', class: '#bd976a', cmnt: '#758575', str: '#c98a7d', num: '#4c9a91', bool: '#4d9375', func: '#80a665',
    type: '#5da994', var: '#4d9375', oper: '#cb7676', section: '#4d9375', esc: '#c99076', insert: '#4d9375', deleted: '#cb7676', err: '#cb7676'
  })
]
