import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";

/** Accent used by the file picker; the editor itself uses the full theme below. */
export const editorAccent = "#ff79c6";

const THEME = String.raw`" Mimir editor theme - near-black background with neon syntax.
if has('termguicolors')
  set termguicolors
endif
set background=dark

hi clear
if exists('syntax_on')
  syntax reset
endif

let g:colors_name = 'mimir'

" --- base surfaces -------------------------------------------------------
hi Normal       guifg=#f8f8f2 guibg=#0e0f12 gui=NONE cterm=NONE
hi NormalNC     guifg=#f8f8f2 guibg=#0e0f12 gui=NONE cterm=NONE
hi NormalFloat  guifg=#f8f8f2 guibg=#161821 gui=NONE cterm=NONE
hi FloatBorder  guifg=#44475a guibg=#161821 gui=NONE cterm=NONE
hi FloatTitle   guifg=#50fa7b guibg=#161821 gui=bold cterm=bold
hi Cursor       guifg=#0e0f12 guibg=#f8f8f2 gui=NONE cterm=NONE
hi lCursor      guifg=#0e0f12 guibg=#f8f8f2 gui=NONE cterm=NONE
hi CursorIM     guifg=#0e0f12 guibg=#f8f8f2 gui=NONE cterm=NONE
hi TermCursor   guifg=#0e0f12 guibg=#f8f8f2 gui=NONE cterm=NONE
hi CursorLine   guibg=#191a24 gui=NONE cterm=NONE
hi CursorColumn guibg=#191a24 gui=NONE cterm=NONE
hi ColorColumn  guibg=#191a24 gui=NONE cterm=NONE
hi LineNr       guifg=#4b5263 guibg=NONE gui=NONE cterm=NONE
hi CursorLineNr guifg=#f1fa8c guibg=NONE gui=bold cterm=bold
hi SignColumn   guifg=#6272a4 guibg=#0e0f12 gui=NONE cterm=NONE
hi FoldColumn   guifg=#4b5263 guibg=#0e0f12 gui=NONE cterm=NONE
hi Folded       guifg=#6272a4 guibg=#161821 gui=italic cterm=italic
hi EndOfBuffer  guifg=#0e0f12 guibg=NONE gui=NONE cterm=NONE
hi NonText      guifg=#3b3d4a guibg=NONE gui=NONE cterm=NONE
hi SpecialKey   guifg=#3b3d4a guibg=NONE gui=NONE cterm=NONE
hi Whitespace   guifg=#3b3d4a guibg=NONE gui=NONE cterm=NONE
hi Conceal      guifg=#6272a4 guibg=NONE gui=NONE cterm=NONE
hi WinSeparator guifg=#2a2c3a guibg=#0e0f12 gui=NONE cterm=NONE
hi VertSplit    guifg=#2a2c3a guibg=#0e0f12 gui=NONE cterm=NONE

" --- selection and search ------------------------------------------------
hi Visual       guifg=NONE guibg=#44475a gui=NONE cterm=NONE
hi VisualNOS    guifg=NONE guibg=#44475a gui=NONE cterm=NONE
hi Search       guifg=#0e0f12 guibg=#ff79c6 gui=NONE cterm=NONE
hi IncSearch    guifg=#0e0f12 guibg=#f1fa8c gui=bold cterm=bold
hi CurSearch    guifg=#0e0f12 guibg=#50fa7b gui=bold cterm=bold
hi MatchParen   guifg=#0e0f12 guibg=#ff79c6 gui=bold cterm=bold

" --- menus, bars and tabs ------------------------------------------------
hi Pmenu        guifg=#f8f8f2 guibg=#161821 gui=NONE cterm=NONE
hi PmenuSel     guifg=#0e0f12 guibg=#ff79c6 gui=bold cterm=bold
hi PmenuSbar    guibg=#282a36 gui=NONE cterm=NONE
hi PmenuThumb   guibg=#6272a4 gui=NONE cterm=NONE
hi PmenuKind    guifg=#8be9fd guibg=#161821 gui=NONE cterm=NONE
hi PmenuKindSel guifg=#0e0f12 guibg=#ff79c6 gui=NONE cterm=NONE
hi PmenuExtra   guifg=#6272a4 guibg=#161821 gui=NONE cterm=NONE
hi PmenuExtraSel guifg=#0e0f12 guibg=#ff79c6 gui=NONE cterm=NONE
hi StatusLine   guifg=#f8f8f2 guibg=#161821 gui=bold cterm=bold
hi StatusLineNC guifg=#6272a4 guibg=#161821 gui=NONE cterm=NONE
hi StatusLineTerm   guifg=#f8f8f2 guibg=#161821 gui=bold cterm=bold
hi StatusLineTermNC guifg=#6272a4 guibg=#161821 gui=NONE cterm=NONE
hi TabLine      guifg=#6272a4 guibg=#0e0f12 gui=NONE cterm=NONE
hi TabLineFill  guifg=#0e0f12 guibg=#0e0f12 gui=NONE cterm=NONE
hi TabLineSel   guifg=#0e0f12 guibg=#ff79c6 gui=bold cterm=bold
hi WinBar       guifg=#f8f8f2 guibg=#0e0f12 gui=bold cterm=bold
hi WinBarNC     guifg=#6272a4 guibg=#0e0f12 gui=NONE cterm=NONE
hi Directory    guifg=#8be9fd guibg=NONE gui=bold cterm=bold
hi Title        guifg=#50fa7b guibg=NONE gui=bold cterm=bold

" --- messages and prompts ------------------------------------------------
hi ErrorMsg     guifg=#ff5555 guibg=NONE gui=bold cterm=bold
hi WarningMsg   guifg=#f1fa8c guibg=NONE gui=bold cterm=bold
hi ModeMsg      guifg=#50fa7b guibg=NONE gui=bold cterm=bold
hi MoreMsg      guifg=#50fa7b guibg=NONE gui=NONE cterm=NONE
hi Question     guifg=#50fa7b guibg=NONE gui=NONE cterm=NONE
hi Error        guifg=#ff5555 guibg=NONE gui=NONE cterm=NONE
hi Todo         guifg=#f1fa8c guibg=NONE gui=bold cterm=bold

" --- spelling, diffs and diagnostics -------------------------------------
hi SpellBad     gui=undercurl guisp=#ff5555 cterm=underline
hi SpellCap     gui=undercurl guisp=#f1fa8c cterm=underline
hi SpellRare    gui=undercurl guisp=#bd93f9 cterm=underline
hi SpellLocal   gui=undercurl guisp=#8be9fd cterm=underline
hi DiffAdd      guifg=#50fa7b guibg=#16251c gui=NONE cterm=NONE
hi DiffChange   guifg=#f1fa8c guibg=#2b2a17 gui=NONE cterm=NONE
hi DiffDelete   guifg=#ff5555 guibg=#2b171a gui=NONE cterm=NONE
hi DiffText     guifg=#0e0f12 guibg=#50fa7b gui=bold cterm=bold
hi Added        guifg=#50fa7b guibg=NONE gui=NONE cterm=NONE
hi Changed      guifg=#f1fa8c guibg=NONE gui=NONE cterm=NONE
hi Removed      guifg=#ff5555 guibg=NONE gui=NONE cterm=NONE
hi DiagnosticError guifg=#ff5555 guibg=NONE gui=NONE cterm=NONE
hi DiagnosticWarn  guifg=#f1fa8c guibg=NONE gui=NONE cterm=NONE
hi DiagnosticInfo  guifg=#8be9fd guibg=NONE gui=NONE cterm=NONE
hi DiagnosticHint  guifg=#bd93f9 guibg=NONE gui=NONE cterm=NONE
hi DiagnosticUnderlineError gui=undercurl guisp=#ff5555 cterm=underline
hi DiagnosticUnderlineWarn  gui=undercurl guisp=#f1fa8c cterm=underline
hi DiagnosticUnderlineInfo  gui=undercurl guisp=#8be9fd cterm=underline
hi DiagnosticUnderlineHint  gui=undercurl guisp=#bd93f9 cterm=underline
hi LspReferenceText  guibg=#2a2c3a gui=NONE cterm=NONE
hi LspReferenceRead  guibg=#2a2c3a gui=NONE cterm=NONE
hi LspReferenceWrite guibg=#2a2c3a gui=bold cterm=bold
hi LspSignatureActiveParameter guifg=#ffb86c gui=bold cterm=bold
hi QuickFixLine guifg=NONE guibg=#2a2c3a gui=bold cterm=bold
hi Underlined   guifg=#8be9fd guibg=NONE gui=underline cterm=underline
hi Ignore       guifg=#0e0f12 guibg=NONE gui=NONE cterm=NONE

" --- traditional syntax groups ------------------------------------------
hi Comment      guifg=#6272a4 guibg=NONE gui=italic cterm=italic
hi Constant     guifg=#bd93f9 guibg=NONE gui=NONE cterm=NONE
hi String       guifg=#f1fa8c guibg=NONE gui=NONE cterm=NONE
hi Character    guifg=#f1fa8c guibg=NONE gui=NONE cterm=NONE
hi Number       guifg=#bd93f9 guibg=NONE gui=NONE cterm=NONE
hi Boolean      guifg=#bd93f9 guibg=NONE gui=NONE cterm=NONE
hi Float        guifg=#bd93f9 guibg=NONE gui=NONE cterm=NONE
hi Identifier   guifg=#f8f8f2 guibg=NONE gui=NONE cterm=NONE
hi Function     guifg=#50fa7b guibg=NONE gui=NONE cterm=NONE
hi Statement    guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Conditional  guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Repeat       guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Label        guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Operator     guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Keyword      guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Exception    guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi PreProc      guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Include      guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Define       guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Macro        guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi PreCondit    guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Type         guifg=#8be9fd guibg=NONE gui=NONE cterm=NONE
hi StorageClass guifg=#8be9fd guibg=NONE gui=NONE cterm=NONE
hi Structure    guifg=#8be9fd guibg=NONE gui=NONE cterm=NONE
hi Typedef      guifg=#8be9fd guibg=NONE gui=NONE cterm=NONE
hi Special      guifg=#ffb86c guibg=NONE gui=NONE cterm=NONE
hi SpecialChar  guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Tag          guifg=#ff79c6 guibg=NONE gui=NONE cterm=NONE
hi Delimiter    guifg=#f8f8f2 guibg=NONE gui=NONE cterm=NONE
hi SpecialComment guifg=#6272a4 guibg=NONE gui=italic cterm=italic
hi Debug        guifg=#ffb86c guibg=NONE gui=NONE cterm=NONE

" Rust's legacy syntax groups.
hi rustKeyword     guifg=#ff79c6 gui=NONE cterm=NONE
hi rustFuncName    guifg=#50fa7b gui=NONE cterm=NONE
hi rustType        guifg=#8be9fd gui=NONE cterm=NONE
hi rustIdentifier  guifg=#f8f8f2 gui=NONE cterm=NONE
hi rustCommentLineDoc guifg=#6272a4 gui=italic cterm=italic

" --- Treesitter ----------------------------------------------------------
if has('nvim')
  hi @comment guifg=#6272a4 gui=italic
  hi @error guifg=#ff5555
  hi @none gui=NONE
  hi @preproc guifg=#ff79c6
  hi @define guifg=#ff79c6
  hi @operator guifg=#ff79c6
  hi @punctuation.delimiter guifg=#f8f8f2
  hi @punctuation.bracket guifg=#f8f8f2
  hi @punctuation.special guifg=#ff79c6
  hi @string guifg=#f1fa8c
  hi @string.regex guifg=#ffb86c
  hi @string.escape guifg=#ff79c6
  hi @string.special guifg=#8be9fd
  hi @string.special.symbol guifg=#bd93f9
  hi @character guifg=#f1fa8c
  hi @character.special guifg=#ff79c6
  hi @boolean guifg=#bd93f9
  hi @number guifg=#bd93f9
  hi @number.float guifg=#bd93f9
  hi @float guifg=#bd93f9
  hi @function guifg=#50fa7b
  hi @function.builtin guifg=#50fa7b
  hi @function.call guifg=#50fa7b
  hi @function.macro guifg=#bd93f9
  hi @function.method guifg=#50fa7b
  hi @function.method.call guifg=#50fa7b
  hi @method guifg=#50fa7b
  hi @method.call guifg=#50fa7b
  hi @constructor guifg=#8be9fd
  hi @parameter guifg=#f8f8f2
  hi @keyword guifg=#ff79c6
  hi @keyword.function guifg=#ff79c6
  hi @keyword.operator guifg=#ff79c6
  hi @keyword.return guifg=#ff79c6
  hi @keyword.conditional guifg=#ff79c6
  hi @keyword.repeat guifg=#ff79c6
  hi @keyword.exception guifg=#ff79c6
  hi @keyword.import guifg=#ff79c6
  hi @keyword.storage guifg=#ff79c6
  hi @conditional guifg=#ff79c6
  hi @repeat guifg=#ff79c6
  hi @label guifg=#ff79c6
  hi @include guifg=#ff79c6
  hi @exception guifg=#ff79c6
  hi @type guifg=#8be9fd
  hi @type.builtin guifg=#8be9fd
  hi @type.definition guifg=#8be9fd
  hi @type.qualifier guifg=#ff79c6
  hi @storageclass guifg=#8be9fd
  hi @structure guifg=#8be9fd
  hi @namespace guifg=#f1fa8c
  hi @module guifg=#f1fa8c
  hi @attribute guifg=#50fa7b
  hi @attribute.builtin guifg=#50fa7b
  hi @property guifg=#ffb86c
  hi @field guifg=#ffb86c
  hi @variable guifg=#f8f8f2
  hi @variable.builtin guifg=#bd93f9
  hi @variable.parameter guifg=#f8f8f2
  hi @variable.member guifg=#ffb86c
  hi @constant guifg=#bd93f9
  hi @constant.builtin guifg=#ffb86c
  hi @constant.macro guifg=#bd93f9
  hi @text guifg=#f8f8f2
  hi @text.strong guifg=#ffb86c gui=bold
  hi @text.emphasis guifg=#f1fa8c gui=italic
  hi @text.underline guifg=#8be9fd gui=underline
  hi @text.title guifg=#50fa7b gui=bold
  hi @text.literal guifg=#f1fa8c
  hi @text.uri guifg=#8be9fd gui=underline
  hi @text.reference guifg=#8be9fd
  hi @tag guifg=#ff79c6
  hi @tag.attribute guifg=#f1fa8c gui=italic
  hi @tag.delimiter guifg=#ff79c6
  hi @markup.strong guifg=#ffb86c gui=bold
  hi @markup.emphasis guifg=#f1fa8c gui=italic
  hi @markup.underline guifg=#8be9fd gui=underline
  hi @markup.heading guifg=#50fa7b gui=bold
  hi @markup.link guifg=#8be9fd gui=underline
  hi @markup.link.url guifg=#8be9fd gui=underline
  hi @markup.raw guifg=#f1fa8c
  hi @markup.list guifg=#ff79c6
  hi @markup.list.checked guifg=#50fa7b
  hi @markup.list.unchecked guifg=#6272a4
  hi @diff.plus guifg=#50fa7b
  hi @diff.minus guifg=#ff5555
  hi @diff.delta guifg=#f1fa8c

  " LSP semantic tokens.
  hi @lsp.type.class guifg=#8be9fd
  hi @lsp.type.enum guifg=#8be9fd
  hi @lsp.type.interface guifg=#8be9fd
  hi @lsp.type.struct guifg=#8be9fd
  hi @lsp.type.typeParameter guifg=#8be9fd
  hi @lsp.type.typeAlias guifg=#8be9fd
  hi @lsp.type.namespace guifg=#f1fa8c
  hi @lsp.type.function guifg=#50fa7b
  hi @lsp.type.method guifg=#50fa7b
  hi @lsp.type.macro guifg=#bd93f9
  hi @lsp.type.property guifg=#ffb86c
  hi @lsp.type.enumMember guifg=#bd93f9
  hi @lsp.type.parameter guifg=#f8f8f2
  hi @lsp.type.variable guifg=#f8f8f2
  hi @lsp.mod.deprecated gui=strikethrough
  hi @lsp.mod.readonly guifg=#bd93f9
  hi @lsp.mod.static guifg=#bd93f9
  hi @lsp.typemod.variable.readonly guifg=#bd93f9
  hi @lsp.typemod.variable.static guifg=#bd93f9
endif

" --- plugin surfaces -----------------------------------------------------
hi TelescopeBorder guifg=#44475a guibg=#161821
hi TelescopeNormal guifg=#f8f8f2 guibg=#161821
hi TelescopePromptNormal guifg=#f8f8f2 guibg=#161821
hi TelescopePromptBorder guifg=#ff79c6 guibg=#161821
hi TelescopePromptTitle guifg=#0e0f12 guibg=#ff79c6 gui=bold
hi TelescopePreviewTitle guifg=#0e0f12 guibg=#50fa7b gui=bold
hi TelescopeResultsTitle guifg=#0e0f12 guibg=#8be9fd gui=bold
hi TelescopeSelection guifg=#f8f8f2 guibg=#2a2c3a gui=bold
hi TelescopeSelectionCaret guifg=#ff79c6 guibg=#2a2c3a
hi TelescopeMatching guifg=#ff79c6 gui=bold
hi NeoTreeNormal guifg=#f8f8f2 guibg=#161821
hi NeoTreeNormalNC guifg=#f8f8f2 guibg=#161821
hi NeoTreeRootName guifg=#50fa7b gui=bold
hi NeoTreeDirectoryName guifg=#8be9fd
hi NeoTreeDirectoryIcon guifg=#8be9fd
hi NeoTreeFileName guifg=#f8f8f2
hi NeoTreeFileIcon guifg=#f8f8f2
hi NeoTreeIndentMarker guifg=#3b3d4a
hi NeoTreeExpander guifg=#6272a4
hi NeoTreeGitAdded guifg=#50fa7b
hi NeoTreeGitModified guifg=#f1fa8c
hi NeoTreeGitDeleted guifg=#ff5555
hi GitSignsAdd guifg=#50fa7b
hi GitSignsChange guifg=#f1fa8c
hi GitSignsDelete guifg=#ff5555

" --- terminal palette ----------------------------------------------------
if has('nvim')
  let g:terminal_color_0  = '#21222c'
  let g:terminal_color_1  = '#ff5555'
  let g:terminal_color_2  = '#50fa7b'
  let g:terminal_color_3  = '#f1fa8c'
  let g:terminal_color_4  = '#bd93f9'
  let g:terminal_color_5  = '#ff79c6'
  let g:terminal_color_6  = '#8be9fd'
  let g:terminal_color_7  = '#f8f8f2'
  let g:terminal_color_8  = '#6272a4'
  let g:terminal_color_9  = '#ff6e6e'
  let g:terminal_color_10 = '#69ff94'
  let g:terminal_color_11 = '#ffffa5'
  let g:terminal_color_12 = '#d6acff'
  let g:terminal_color_13 = '#ff92df'
  let g:terminal_color_14 = '#a4ffff'
  let g:terminal_color_15 = '#ffffff'
else
  let g:terminal_ansi_colors = ['#21222c', '#ff5555', '#50fa7b', '#f1fa8c', '#bd93f9', '#ff79c6', '#8be9fd', '#f8f8f2', '#6272a4', '#ff6e6e', '#69ff94', '#ffffa5', '#d6acff', '#ff92df', '#a4ffff', '#ffffff']
endif
`;

function editorCommandName(command: string): string {
  return basename(command).replace(/\.exe$/i, "").toLowerCase();
}

export function isVimEditor(command: string): boolean {
  return editorCommandName(command) === "nvim" || editorCommandName(command) === "vim" || editorCommandName(command) === "vi";
}

export function editorThemePath(env: NodeJS.ProcessEnv = process.env): string {
  const base = env.XDG_DATA_HOME?.trim() || join(homedir(), ".local", "share");
  return join(base, "mimir", "editor", "mimir.vim");
}

/**
 * Keep the theme inside Mimir's data directory and source it after the user's
 * init/plugins have loaded, so their configuration still runs. Returns no
 * arguments for editors that cannot read Vimscript.
 */
export function editorThemeArgs(command: string, env: NodeJS.ProcessEnv = process.env): string[] {
  if (!isVimEditor(command)) return [];
  const path = editorThemePath(env);
  try {
    mkdirSync(dirname(path), { recursive: true });
    if (!existsSync(path) || readFileSync(path, "utf8") !== THEME) {
      writeFileSync(path, THEME, "utf8");
    }
  } catch {
    return [];
  }
  const quoted = path.replace(/'/g, "''");
  return [
    "-c",
    "if has('termguicolors') | set termguicolors | endif",
    "-c",
    "set background=dark",
    "-c",
    `execute 'source ' . fnameescape('${quoted}')`,
  ];
}
