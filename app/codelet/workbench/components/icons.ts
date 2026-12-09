
const PATHS = {
  // The mark: a bracket and the prompt after it — code, and the place it is written in, which
  // is also a lowercase c. One bracket rather than two so the chevron can be twice the size,
  // it being the half that has to survive a 16px tab. The same path `docs/` carries.
  codelet: "M10 4.5H6v15h4M14.25 8.25 17.75 12l-3.5 3.75",
  // VSCode's `explorer-view-icon`, which is the `files` codicon: two pages, the front one with
  // the corner folded. Taken as published rather than redrawn — one of the three the bar wears
  // in VSCode's own hand ({@link FILLED}).
  files:
    "M8.88 20.75H17.29C16.85 21.5 16.05 22 15.13 22H8.88C6.11 22 3.88 19.76 3.88 17V7C3.88 6.07 4.37 5.28 5.13 4.84V17C5.13 19.06 6.81 20.75 8.88 20.75ZM20.13 8.77V17C20.13 18.38 19 19.5 17.63 19.5H8.88C7.5 19.5 6.38 18.38 6.38 17V4.5C6.38 3.12 7.5 2 8.88 2H13.36C13.85 2 14.33 2.2 14.68 2.55L19.58 7.44C19.93 7.8 20.13 8.27 20.13 8.77ZM13.88 7.63C13.88 7.97 14.16 8.25 14.5 8.25H18.62L13.88 3.51V7.63ZM18.88 17V9.5H14.5C13.47 9.5 12.63 8.66 12.63 7.63V3.25H8.88C8.18 3.25 7.63 3.81 7.63 4.5V17C7.63 17.69 8.18 18.25 8.88 18.25H17.63C18.31 18.25 18.88 17.69 18.88 17Z",
  // The pane and the column it opens down the near edge of it. `files` is the tree itself and
  // says so in the bar it names a tab of; here it is a button among an editor's own, where two
  // sheets read as a copy of one.
  sidebar: "M5 4h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM10 4v16",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-4-4",
  // The key the palette is opened with where there is a keyboard to hold it down on, which is
  // the whole of what the button carrying it says: this is that, for a screen that has none.
  command:
    "M9 9h6v6H9zM9 9H6a3 3 0 1 1 3-3v3M15 9h3a3 3 0 1 0-3-3v3M9 15H6a3 3 0 1 0 3 3v-3M15 15h3a3 3 0 1 1-3 3v-3",
  // A funnel: what a tree is narrowed with, which is not the magnifier a search is run with.
  filter: "M21 4H3l7 8.5V19l4 2v-8.5z",
  add: "M12 5v14M5 12h14",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6zM14 2v6h6",
  // The tab and the body under it. `files` above is two sheets and is what a tree is called in
  // the bar; this is one directory, which is what a row of one stands for.
  folder: "M4 17V8a2 2 0 0 1 2-2h3.5l2 2H18a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2",
  // The one that points right, which is what a row about to unfold wears; the shell turns it
  // rather than swapping it. The other three are drawn because a name is not a rotation: an
  // extension writing `chevron-down` means down, and nothing here could read that off `chevron`.
  chevron: "M9 6l6 6-6 6",
  "chevron-down": "M6 9l6 6 6-6",
  "chevron-left": "M15 6l-6 6 6 6",
  "chevron-up": "M6 15l6-6 6 6",
  // An arrow the other way and the line it came along: the one step back a multi-step quick
  // input offers, which is what `QuickInputButtons.Back` is drawn as.
  back: "M20 12H5M11 6l-6 6 6 6",
  collapse: "M8 4l4 4 4-4M8 20l4-4 4 4M4 12h16",
  close: "M6 6l12 12M18 6L6 18",
  // Two arrows out to opposite corners: a window put back in the pane is what is in it given the
  // whole of it, which is a maximize rather than a fold-away.
  dock: "M14 10l6-6M15.5 4H20v4.5M10 14l-6 6M8.5 20H4v-4.5",
  // Three dots, drawn as circles: a zero-length path would be a dot the stroke's own width.
  more: "M4 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M11 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0M18 12a1 1 0 1 0 2 0a1 1 0 1 0-2 0",
  sun: "M12 4V2M12 22v-2M4 12H2M22 12h-2M6.3 6.3 4.9 4.9M19.1 19.1l-1.4-1.4M6.3 17.7l-1.4 1.4M19.1 4.9l-1.4 1.4M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z",
  moon: "M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z",
  check: "M5 12.5l4.5 4.5L19 7",
  error: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9.5 9.5l5 5M14.5 9.5l-5 5",
  // The bang's dot is a zero-length segment, which the round cap paints as a dot of the
  // stroke's own width — which is the size it wants, where `more`'s three did not.
  warning: "M12 4 2 20h20zM12 10.5v4M12 17.4v.2",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 11.5v5M12 7.8v.2",
  // Three quarters of a circle, so there is something to see going round.
  loading: "M12 3a9 9 0 1 0 9 9",
  // VSCode's `extensions-view-icon`: three blocks and a fourth turned on its corner, the one
  // that was added. Published rather than redrawn, as `files` above ({@link FILLED}).
  extensions:
    "M21.91 7.79C21.91 7.26 21.7 6.77 21.33 6.4L17.67 2.74C16.94 2 15.65 2 14.91 2.74L12 5.65V5.47C12 4.38 11.11 3.49 10.02 3.49H4.07C2.98 3.49 2.09 4.38 2.09 5.47V20.02C2.09 21.11 2.98 22 4.07 22H18.61C19.7 22 20.59 21.11 20.59 20.02V14.07C20.59 12.97 19.7 12.08 18.61 12.08H18.42L21.33 9.17C21.7 8.8 21.91 8.31 21.91 7.79ZM4.07 4.81H10.02C10.38 4.81 10.68 5.11 10.68 5.47V12.08H3.41V5.47C3.41 5.11 3.71 4.81 4.07 4.81ZM3.41 20.02V13.4H10.68V20.68H4.07C3.71 20.68 3.41 20.38 3.41 20.02ZM19.27 14.07V20.02C19.27 20.38 18.97 20.68 18.61 20.68H12V13.4H18.61C18.97 13.4 19.27 13.7 19.27 14.07ZM12 12.08V9.92L14.16 12.08H12ZM20.4 8.23L16.74 11.9C16.5 12.14 16.08 12.14 15.84 11.9L12.18 8.23C12.06 8.11 12 7.96 12 7.79C12 7.62 12.06 7.46 12.18 7.34L15.84 3.68C15.96 3.55 16.12 3.49 16.29 3.49C16.46 3.49 16.62 3.55 16.74 3.68L20.4 7.34C20.52 7.46 20.59 7.62 20.59 7.79C20.59 7.95 20.52 8.11 20.4 8.23Z",
  lock: "M8 10V7a4 4 0 0 1 8 0v3M7 10h10a1 1 0 0 1 1 1v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1v-8a1 1 0 0 1 1-1z",
  // An eye: what a file looks like rather than what it says, which is what a preview is.
  preview:
    "M2 12c2.5-4 6-6.5 10-6.5S19.5 8 22 12c-2.5 4-6 6.5-10 6.5S4.5 16 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z",
  // Three quarters of a circle closed by the thumb notch, and three dots of paint on it —
  // zero-length segments, which the round cap paints at the stroke's own width.
  palette:
    "M12 21a9 9 0 1 1 9-9 3.5 3.5 0 0 1-3.5 3.5H15a2 2 0 0 0-2 2 2.5 2.5 0 0 1-1 3.5zM8.4 9.5v.01M12 7.8v.01M15.6 9.5v.01",
  // A play head in a circle: what is here to be run, and the same glyph the Tasks pane draws
  // down its own rows. VSCode's `play-circle`, which is what `$(play)` and `$(run)` mean — not
  // `debug-alt` below, which is the Tasks *container* and a different picture.
  run: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M10.5 8.5 16 12l-5.5 3.5z",
  // VSCode's `run-view-icon`, the third taken as published: a play head with a bug under it.
  // Kept under the codicon's own name, so an extension writing `$(debug-alt)` lands on it
  // without an alias. What that bug says is VSCode's — its view is Run *and Debug*, and there
  // is no debugger anywhere in codelet; the Tasks pane wears it because it was asked for.
  "debug-alt":
    "M20.54 12.68L14.37 16.15C14.13 15.71 13.76 15.35 13.29 15.17L13.3 15.16L19.85 11.47C20.33 11.2 20.33 10.52 19.85 10.26L8.72 4C8.26 3.73 7.68 4.07 7.68 4.6V9.47C7.19 9.47 6.73 9.59 6.29 9.74V4.6C6.29 3.01 8.01 2 9.4 2.78L20.53 9.05C21.95 9.84 21.95 11.89 20.53 12.69L20.54 12.68ZM11.86 14.63V16.43H12.55C12.94 16.43 13.25 16.74 13.25 17.13C13.25 17.51 12.94 17.82 12.55 17.82H11.86C11.86 18.36 11.76 18.87 11.57 19.34L13.05 20.81C13.32 21.08 13.32 21.52 13.05 21.8C12.91 21.93 12.73 22 12.55 22C12.38 22 12.2 21.93 12.06 21.8L10.83 20.56C10.06 21.44 8.94 22 7.68 22C6.43 22 5.3 21.44 4.54 20.56L3.3 21.8C3.17 21.93 2.99 22 2.81 22C2.63 22 2.46 21.93 2.32 21.8C2.05 21.52 2.05 21.08 2.32 20.81L3.79 19.34C3.61 18.87 3.51 18.36 3.51 17.82H2.81C2.43 17.82 2.12 17.51 2.12 17.13C2.12 16.74 2.43 16.43 2.81 16.43H3.51V14.63L2.32 13.44C2.05 13.17 2.05 12.73 2.32 12.46C2.59 12.19 3.03 12.19 3.3 12.46L4.49 13.65H4.9C4.9 12.11 6.15 10.87 7.68 10.87C9.22 10.87 10.47 12.11 10.47 13.65H10.87L12.06 12.46C12.33 12.19 12.77 12.19 13.05 12.46C13.32 12.73 13.32 13.17 13.05 13.44L11.86 14.63ZM6.29 13.65H9.07C9.07 12.88 8.45 12.26 7.68 12.26C6.91 12.26 6.29 12.88 6.29 13.65ZM10.47 15.04H4.9V17.82C4.9 19.36 6.15 20.61 7.68 20.61C9.22 20.61 10.47 19.36 10.47 17.82V15.04Z",
  // A pulse crossing flat ground: the one entry that reads as a number changing over time.
  activity: "M22 12h-4l-3 9L9 3l-3 9H2",
  // A broadcast: a point and two arcs either side of it going out. What is being shared is one
  // workspace and the rest is who is hearing it, which is not the `activity` pulse beside it.
  // VSCode's `broadcast` says the same thing in the same shape, which is what the alias below is
  // for. Nothing here draws it any more — `live-share` below is what that extension wears
  // everywhere it names itself — so this is the vocabulary's alone, for whoever writes
  // `$(broadcast)` at a glyph nothing else in the set says.
  live: "M12 10.5a1.5 1.5 0 1 0 0 3 1.5 1.5 0 0 0 0-3M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8",
  // VSCode's `live-share-view-icon`: a window with an arrow curving up out of it. What that
  // extension is, everywhere it says so — the container, its two command buttons and the footer
  // it writes while there is no session ({@link FILLED}).
  "live-share":
    "M10.13 3.88C10.47 3.88 10.75 4.16 10.75 4.5C10.75 4.85 10.47 5.13 10.13 5.13H5.75C4.37 5.13 3.25 6.24 3.25 7.63V17.62C3.25 19.01 4.37 20.12 5.75 20.12H15.75C17.13 20.12 18.25 19.01 18.25 17.62V15.75C18.25 15.4 18.53 15.12 18.88 15.12C19.22 15.12 19.5 15.4 19.5 15.75V17.62C19.5 19.7 17.82 21.37 15.75 21.37H5.75C3.68 21.37 2 19.7 2 17.62V7.63C2 5.55 3.68 3.88 5.75 3.88H10.13ZM15.13 2.63C15.28 2.63 15.43 2.68 15.54 2.79L21.79 8.41C21.93 8.53 22 8.7 22 8.88C22 9.05 21.93 9.22 21.79 9.34L15.54 14.96C15.43 15.07 15.28 15.12 15.13 15.12C14.71 15.12 14.5 14.77 14.5 14.5V11.8C10.51 12.16 7.81 15.76 7.13 16.92L6.93 17.28C6.83 17.49 6.61 17.62 6.37 17.62C6 17.62 5.75 17.32 5.75 17C5.75 5.57 14.27 5.78 14.5 5.77V3.25L14.51 3.16C14.53 3.01 14.69 2.63 15.12 2.63H15.13ZM15.75 6.38C15.75 6.72 15.47 7 15.13 7C11.89 7 9.9 8.31 8.7 10.15C7.84 11.46 7.35 13.08 7.14 14.76C7.68 14.11 8.34 13.44 9.09 12.83C10.68 11.56 12.75 10.52 15.13 10.52C15.47 10.52 15.75 10.8 15.75 11.14V13.09L20.44 8.87L15.75 4.65V6.37L15.75 6.38Z",
  // A prompt and the line beside it, which is what a terminal is before anything is typed.
  terminal: "M4 7l5 5-5 5M13 17h7",
  // A bubble with a tail, and two lines of what was said in it.
  chat: "M4 5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4zM8 8h8M8 11.5h5",
  // An arrow onto the ground it lands on: what leaves the page rather than what moves in it.
  download: "M12 3v11M8 10l4 4 4-4M5 20h14",
  // `loading`'s three quarters with the head drawn on: the same circle stopped, which is what
  // one more time round is before anybody asks for it.
  refresh: "M20 12a8 8 0 1 1-2.3-5.6M20 4v4h-4",
  // An arrow that turns back on itself: half a circle over the top, a tail down the far side,
  // and the head at the near end of the arc — VSCode's own `discard`, which is the glyph a
  // reader has already learnt this gesture from, redrawn as a stroke rather than lifted. Not
  // `refresh` reversed, which is what it was first: a circle closed is one more time round,
  // and what this says is that the way back is somewhere else.
  discard: "M6 3.5v5.5h5.5M9.5 6a5.7 5.7 0 1 1 8 8l-7.5 7.5",
  // The same arrow with the mirror held up to it — every point at `24 - x`, the arc's sweep
  // turned over with them. What comes back is what went away, so the pair in the crumb row has
  // to be one glyph read both ways rather than two drawings that happen to face apart.
  redo: "M18 3.5v5.5h-5.5M14.5 6a5.7 5.7 0 1 0 -8 8l7.5 7.5",
  // A floppy disk, which is what "save" is a picture of everywhere it is one: the body with its
  // corner taken off, the shutter across the top, the label across the foot. Nothing else says
  // *write this down* in a row where the arrows either side of it already say *move*.
  save: "M4 5a1 1 0 0 1 1-1h11l4 4v11a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1zM8 4v5h7V4M8 20v-6h8v6",
  // A box with a corner missing and an arrow out of it: what opens away from this page, which
  // is `download` above pointing the other way.
  external: "M14 4h6v6M20 4l-8 8M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5",
  // Two sheets, one over the other — which is what `sidebar` above stays clear of.
  copy: "M10 8h9a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1M6 16H5a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h10a1 1 0 0 1 1 1v1",
  // A pencil, tip at the bottom where a hand would hold it, and the line across it is the nib:
  // without that it is a stroke with a lump on the end rather than something that writes.
  edit: "M16.5 3.5a2.8 2.8 0 1 1 4 4L7.5 20.5 3 22l1.5-4.5M14.5 5.5l4 4",
  // VSCode's `settings-gear`, which is the mark at the foot of its activity bar and is where
  // this is headed. Its `gear` is the same artwork on the 16 grid — both refit to the same
  // path, so there is no cheaper one of it to take ({@link FILLED}).
  //
  // The one entry here that costs anything: eight smooth lobes and a hub is 2.7kb of curve,
  // where the polygon this replaces was 270 bytes. Taken anyway because a settings glyph is
  // read rather than glanced at, and a straight-edged cog beside seven published marks is the
  // one that looks drawn by hand. `settings` and `settings-gear` alias in, so all three names
  // land here.
  gear: "M12 9.14C10.42 9.14 9.14 10.42 9.14 12C9.14 13.58 10.42 14.86 12 14.86C13.58 14.86 14.86 13.58 14.86 12C14.86 10.42 13.58 9.14 12 9.14ZM12 13.43C11.21 13.43 10.57 12.79 10.57 12C10.57 11.21 11.21 10.57 12 10.57C12.79 10.57 13.43 11.21 13.43 12C13.43 12.79 12.79 13.43 12 13.43ZM21.38 14.45L19.54 12.9C19.49 12.85 19.45 12.81 19.4 12.76C18.98 12.26 19.04 11.52 19.54 11.1L21.38 9.55C21.56 9.39 21.63 9.15 21.56 8.92C21.12 7.57 20.4 6.34 19.45 5.3C19.34 5.17 19.18 5.1 19.02 5.1C18.95 5.1 18.88 5.11 18.82 5.14L16.55 5.94C16.49 5.97 16.43 5.98 16.37 5.99C16.29 6.01 16.22 6.01 16.15 6.01C15.59 6.01 15.1 5.62 14.99 5.05L14.56 2.69C14.52 2.45 14.33 2.27 14.1 2.22C13.41 2.07 12.71 2 12 2C11.29 2 10.59 2.07 9.9 2.22C9.67 2.27 9.49 2.45 9.44 2.69L9.01 5.05C9 5.11 8.98 5.17 8.96 5.23C8.79 5.71 8.33 6.01 7.85 6.01C7.72 6.01 7.58 5.99 7.45 5.95L5.19 5.14C5.12 5.12 5.05 5.1 4.99 5.1C4.82 5.1 4.66 5.17 4.55 5.3C3.6 6.34 2.88 7.58 2.44 8.92C2.37 9.15 2.44 9.4 2.62 9.55L4.46 11.1C4.51 11.14 4.56 11.19 4.6 11.24C5.02 11.73 4.96 12.48 4.46 12.9L2.62 14.45C2.44 14.6 2.37 14.85 2.44 15.08C2.88 16.42 3.6 17.66 4.55 18.7C4.66 18.83 4.82 18.9 4.99 18.9C5.05 18.9 5.12 18.88 5.19 18.86L7.45 18.05C7.51 18.03 7.57 18.02 7.64 18C7.71 17.99 7.78 17.99 7.85 17.99C8.41 17.99 8.91 18.38 9.01 18.95L9.44 21.31C9.49 21.55 9.67 21.73 9.9 21.78C10.59 21.93 11.29 22 12 22C12.71 22 13.42 21.93 14.1 21.78C14.33 21.73 14.52 21.55 14.56 21.31L14.99 18.95C15 18.89 15.02 18.83 15.04 18.77C15.21 18.29 15.67 17.99 16.15 17.99C16.29 17.99 16.42 18.01 16.55 18.05L18.82 18.86C18.88 18.88 18.95 18.9 19.01 18.9C19.18 18.9 19.34 18.83 19.45 18.7C20.4 17.66 21.12 16.42 21.56 15.08C21.63 14.85 21.56 14.6 21.38 14.45L21.38 14.45ZM18.75 17.32L17.03 16.71C16.75 16.61 16.45 16.56 16.15 16.56C15.06 16.56 14.07 17.25 13.7 18.28C13.65 18.41 13.61 18.55 13.59 18.69L13.26 20.48C12.84 20.54 12.42 20.57 12 20.57C11.58 20.57 11.16 20.54 10.74 20.48L10.42 18.69C10.19 17.45 9.11 16.55 7.85 16.55C7.7 16.55 7.54 16.57 7.38 16.6C7.24 16.62 7.11 16.66 6.97 16.71L5.25 17.32C4.72 16.66 4.3 15.94 3.99 15.16L5.38 13.99C5.92 13.54 6.24 12.9 6.3 12.21C6.36 11.52 6.14 10.84 5.68 10.31C5.59 10.2 5.49 10.1 5.38 10.01L3.99 8.83C4.3 8.06 4.72 7.33 5.25 6.68L6.97 7.29C7.25 7.39 7.55 7.44 7.85 7.44C8.95 7.44 9.94 6.75 10.31 5.72C10.35 5.58 10.39 5.44 10.42 5.31L10.74 3.52C11.16 3.46 11.58 3.43 12 3.43C12.42 3.43 12.84 3.46 13.26 3.52L13.59 5.3C13.81 6.54 14.89 7.44 16.15 7.44C16.31 7.44 16.46 7.43 16.62 7.4C16.76 7.37 16.9 7.34 17.03 7.29L18.75 6.68C19.28 7.33 19.7 8.05 20.01 8.83L18.62 10.01C18.09 10.46 17.76 11.09 17.7 11.78C17.65 12.48 17.87 13.15 18.32 13.68C18.41 13.79 18.51 13.89 18.62 13.98L20.01 15.16C19.7 15.94 19.28 16.66 18.76 17.32L18.75 17.32Z",
  // A bust in a circle, which is VSCode's `account` and the mark at the foot of its activity
  // bar. Drawn as a stroke rather than taken as published, unlike `gear` beside it: the picture
  // is a head and two shoulders inside the same 9-radius circle `run` and `info` are drawn in,
  // and there is nothing in the published geometry this hand cannot say. The shoulders end on
  // the circle they are in, as the codicon's do.
  account:
    "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7.4a2.4 2.4 0 1 0 0 4.8 2.4 2.4 0 0 0 0-4.8M6.6 19.2a5.4 5.4 0 0 1 10.8 0",
  // A plug: two prongs, the body under them and the cord out the bottom. What a connection
  // nobody has made yet looks like, where `check` and `error` are what one that was made does.
  plug: "M9 3v5M15 3v5M6 8h12v4a6 6 0 0 1-12 0zM12 18v3",
  // A bin: the lid across, the handle standing on it, and the body closed under.
  trash: "M4 7h16M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2M6 7v11a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V7",
  // Lucide's `signpost`, for the playground's Pages view.
  signpost:
    "M12 13v8M12 3v3M18 6a2 2 0 0 1 1.387.56l2.307 2.22a1 1 0 0 1 0 1.44l-2.307 2.22A2 2 0 0 1 18 13H6a2 2 0 0 1-1.387-.56l-2.306-2.22a1 1 0 0 1 0-1.44l2.306-2.22A2 2 0 0 1 6 6z",
  // Open VSX's own mark, which is the one thing here nobody gets to redraw: two parallelograms
  // stepping down and the diamond beside them, scaled out of the logo's 725×131 into this 24
  // and left in the same proportions. Filled rather than stroked, the shapes being the mark —
  // and in `currentColor` rather than the brand purple, so the activity bar can dim it like
  // every other icon and a dark theme is not answered with one colour.
  openvsx: "M5 2.5h7l3.5 6.1h-7zM8.1 9.4h7l-3.5 6h-7zM15.9 9.4l3.5 6-3.5 6.1-3.5-6.1z",
  // VSCode's `cloud-download`, and the Marketplace pane's: a cloud with a circle over its
  // shoulder and an arrow coming down out of it. What could be running, where `extensions`
  // above is what is — the one it sits next to in the bar, so the two had to be nothing like
  // each other. A registry over the network is the whole of what that pane is, which no
  // rearrangement of the blocks beside it would have said ({@link FILLED}).
  "cloud-download":
    "M16 8.67C12.69 8.67 10 11.35 10 14.67C10 17.98 12.69 20.67 16 20.67C19.31 20.67 22 17.98 22 14.67C22 11.35 19.31 8.67 16 8.67ZM19.14 15.14L16.47 17.81C16.41 17.87 16.33 17.92 16.26 17.95C16.18 17.98 16.09 18 16.01 18H16C15.91 18 15.82 17.98 15.75 17.95C15.67 17.92 15.6 17.87 15.53 17.81L15.53 17.81L12.86 15.14C12.6 14.88 12.6 14.46 12.86 14.2C13.12 13.94 13.55 13.94 13.81 14.2L15.33 15.73V11.33C15.33 10.97 15.63 10.67 16 10.67C16.37 10.67 16.67 10.97 16.67 11.33V15.73L18.19 14.2C18.45 13.94 18.88 13.94 19.14 14.2C19.4 14.46 19.4 14.88 19.14 15.14H19.14ZM6.33 15.33H8.67V16.67H6.33C3.94 16.67 2 14.73 2 12.33C2 10.04 3.78 8.16 6.04 8.01C6.36 5.37 8.61 3.33 11.33 3.33C13.82 3.33 15.88 5.04 16.48 7.33H15.08C14.53 5.78 13.07 4.67 11.33 4.67C9.12 4.67 7.33 6.46 7.33 8.67C7.33 9.03 7.03 9.33 6.67 9.33H6.33C4.68 9.33 3.33 10.68 3.33 12.33C3.33 13.99 4.68 15.33 6.33 15.33Z",
  // GitHub's own mark, in the same bargain `openvsx` above is: a logo is not something to
  // redraw, so it is the published path scaled into this 24 and filled rather than stroked —
  // in `currentColor`, so the activity bar dims it like every other icon.
  github:
    "M12 .5C5.7.5.6 5.6.6 11.9c0 5 3.3 9.3 7.8 10.8.6.1.8-.2.8-.6v-2c-3.2.7-3.8-1.5-3.8-1.5-.5-1.3-1.3-1.7-1.3-1.7-1-.7.1-.7.1-.7 1.1.1 1.7 1.2 1.7 1.2 1 1.7 2.7 1.2 3.4.9.1-.7.4-1.2.7-1.5-2.6-.3-5.3-1.3-5.3-5.7 0-1.3.4-2.3 1.2-3.1-.1-.3-.5-1.5.1-3 0 0 1-.3 3.1 1.2a10.8 10.8 0 0 1 5.7 0c2.2-1.5 3.1-1.2 3.1-1.2.6 1.5.2 2.7.1 3 .8.8 1.2 1.8 1.2 3.1 0 4.4-2.7 5.4-5.3 5.7.4.4.8 1.1.8 2.2v3.3c0 .4.2.7.8.6a11.4 11.4 0 0 0 7.8-10.8C23.4 5.6 18.3.5 12 .5z",
  // A box seen from the corner: the silhouette, the seam across its lid, the edge down the
  // front, and the flap over the top left. What a package is, rather than whose — a logo would
  // have said npm where every manager writes the same `package.json`.
  package:
    "M12 2.6 20.5 7.5v9.8L12 22.2 3.5 17.3V7.5zM3.5 7.5 12 12.4l8.5-4.9M12 12.4v9.8M7.75 5.05l8.5 4.9",
  // Five points, stroked like the rest: what a repository's stars are counted in, and the one
  // number on a card that says how many people have looked at it.
  star: "M12 3.6l2.6 5.3 5.8.8-4.2 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8L3.6 9.7l5.8-.8z",
  // A branch: two nodes on a trunk and a third off to the side, curving back into it. What a
  // history looks like rather than what a file does, which is what `files` and `copy` are.
  scm: "M6 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4M18 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4M6 8v8M18 10v1a4 4 0 0 1-4 4H6",
  // A line that ran out of room and came back under itself, with the arrow at the end of it:
  // the thing the toggle does, drawn rather than named ({@link ./EditorGroup.tsx | WrapToggle}).
  "word-wrap": "M4 6h16M4 12h13a3 3 0 0 1 0 6H8M11 15l-3 3 3 3",
};

/**
 * The entries drawn as shapes rather than strokes, and the two reasons there are any: a logo has
 * no stroke to be redrawn in, and the three activity bar glyphs VSCode is read by are its own
 * published paths rather than this set's reading of them.
 *
 * Every one of them is refitted onto this grid — the ink centred and 20 of the 24 units across,
 * which is what the hand-drawn set sits on with its stroke. A codicon is authored to fill its
 * box, and pasted in unchanged it is the one icon in the bar a fifth larger than its neighbours.
 * The published geometry is untouched otherwise: `scripts/` has no part in this, the paths being
 * written down here once rather than fetched by anything that runs.
 */
const FILLED = new Set<IconName>([
  "openvsx",
  "github",
  "files",
  "extensions",
  "debug-alt",
  "live-share",
  "cloud-download",
  "gear",
]);

export type IconName = keyof typeof PATHS;

/** One of the strokes above as what it is drawn from, for whoever is putting a glyph in a node
 * CodeMirror owns rather than in a tree preact does — where {@link Icon} is not available and the
 * markup is written out by hand ({@link ./language.ts}). */
export const iconStroke = (name: IconName) => ({ path: PATHS[name], filled: FILLED.has(name) });

/**
 * VSCode's own names for strokes this set already has, which is the whole of what a codicon can
 * be answered with here. An extension written for VSCode names one of those everywhere a name
 * is taken — a `ThemeIcon` on a tree row or a quick pick item, `$(name)` in a status bar item,
 * a command's `icon` in somebody's manifest — and every one of them arrives as a string
 * ({@link iconNameOf}).
 *
 * Only where the shape is the same shape — a name pointed at a glyph that means something else
 * is worse than a gap, which is the grammar converter's own rule
 * ({@link ../../../.agents/extensions/vsix.md}). What is not in here draws nothing, as an
 * unknown id does in VSCode.
 */
const ALIASES: Record<string, IconName> = {
  "arrow-left": "back",
  broadcast: "live",
  "chevron-right": "chevron",
  "collapse-all": "collapse",
  comment: "chat",
  "comment-discussion": "chat",
  ellipsis: "more",
  eye: "preview",
  "eye-watch": "preview",
  "file-directory": "folder",
  "git-branch": "scm",
  "kebab-horizontal": "more",
  "link-external": "external",
  "logo-github": "github",
  "mark-github": "github",
  paintcan: "palette",
  pencil: "edit",
  play: "run",
  plus: "add",
  pulse: "activity",
  "remove-close": "close",
  "repo-sync": "refresh",
  settings: "gear",
  "settings-gear": "gear",
  "source-control": "scm",
  "star-empty": "star",
  "star-full": "star",
  "symbol-folder": "folder",
  sync: "refresh",
  trashcan: "trash",
  // VSCode draws its own `undo` as the arrow `discard` above already is, and `redo` is the
  // mirror this set now has under that name: a manifest writing either pair lands on the pair.
  undo: "discard",
  x: "close",
};

export const isIconName = (name: string): name is IconName => name in PATHS;

/**
 * What a tab wears where its name is no filename to read a glyph off, drawn by
 * {@link ./EditorTab.tsx | TabGlyph} — three kinds, none of which the other two could say:
 *
 * - one of the strokes above, which is the workbench's own chrome;
 * - a file, for the glyph its name earns out of {@link ./FileIcon.tsx} — what a tab standing for
 *   a document wants, a preview of one above all, there being no stroke here for a language;
 * - an image at an address, for a page's own mark. Told apart from a name by the scheme, no
 *   stroke here having a colon in it — and an address rather than a `Uri` because the workbench
 *   does nothing with it but put it in a `src`.
 */
export type TabIcon = IconName | `${string}:${string}` | { readonly file: string };

/**
 * A name from outside — an extension's, and so VSCode's vocabulary rather than this one — as a
 * stroke, or nothing at all. Every place a name arrives as a string goes through here rather
 * than casting it, which is what the four of them used to do.
 *
 * `$(name)` is unwrapped, that being how a manifest writes one, and `~spin` after it is a
 * modifier rather than part of the name: VSCode spins whichever glyph it was written on and
 * there is one thing here that turns, so anything asked to spin is {@link loading}. What that
 * says — something is happening and it has not finished — is the whole of what the modifier is
 * ever used for.
 */
export function iconNameOf(name: string): IconName | undefined {
  const written = name.startsWith("$(") && name.endsWith(")") ? name.slice(2, -1) : name;
  const [id = "", modifier] = written.split("~");
  if (modifier === "spin") return "loading";
  return isIconName(id) ? id : ALIASES[id];
}

