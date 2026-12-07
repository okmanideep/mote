# Mote
Markdown Server for notes and other md files

## Demo
https://user-images.githubusercontent.com/5300499/209446094-177336d5-270b-4de6-bb4a-0476602cb5a3.mp4

## Features
* Syntax highlighting for code blocks
* Diagrams using `mermaid` code blocks [similar to Github](https://docs.github.com/en/get-started/writing-on-github/working-with-advanced-formatting/creating-diagrams#creating-mermaid-diagrams)
* Light and Dark themes along with a switch
* Live Preview
* Search every source directory, ranking fuzzy filename matches above content matches
* Works for any markdown file anywhere in the disk, cleaner URLs for files in `motes_dir`

## Installation
* `git clone git@github.com:okmanideep/mote`
* `cd mote`
* `npm i` (install all dependencies)
* `npm i -g` (install the cli globally)

Until the Mermaid server renderer is published, Mote installs `mmdr-node` and its platform
binary from packed tarballs in the sibling `../mmdr-node/dist` checkout. Keep both repositories
next to each other when installing.

## Starting Mote
`mote start`

To install the current checkout globally and restart Mote, run `make install`. If Tailscale is installed, connected, and already serving Mote's configured site port, the script temporarily disables and then restores that Serve route around the restart. Otherwise, it leaves Tailscale Serve unchanged.

> **Note**: Interactively configures mote the first time

#### Configuration
```json
{
  "site_port": 3000,
  "motes_dir": "/Users/okmanideep/Dropbox/notes"
}
```
Live reload is served on the site port at `/ws`, so no second port is needed.
Windows: `~/AppData/Local/mote/config.json`  
Linux: `~/.config/mote/config.json`  
MacOs: `~/Library/Preferences/mote/config.json`

## Adding source directories
`mote source ~/Documents/reports`

Search and the home page's _Recently modified_ list cover every source directory. The
notes directory (`motes_dir`) is always a source; directories added here are stored in
Mote's data directory (`sources.json`, next to `recent-files.json`) and take effect
without restarting the server.

* `mote source --list` lists the source directories
* `mote source --remove ~/Documents/reports` removes an added source

## Opening a file
`mote open path/to/file.md`

💡**Protip**: 
If you use vim, you can use the following vim script and have your preferred key-binding to open you notes or any markdown file in the browser
```vim
function s:OpenMote()
    let l:command = 'mote open '.expand('%:t')
    call system(l:command)
endfunction

command! OpenMote :call <SID>OpenMote()
" map to your preferred key combo
nnoremap gm <cmd>OpenMote<CR>
```

<details>
<summary>Expand for Lua Configuration</summary>

```lua
local open_mote = function ()
	local filename = vim.fn.expand('%:t')
	vim.fn.system({
		"mote",
		"open",
		filename,
	})
end

vim.keymap.set('n', 'gm', open_mote, { desc = "Open in Mote" })
```

</details>

## Rendering a static file
`mote render path/to/file.md -o /tmp/note.html`

Writes one self-contained HTML file and prints its absolute path. Without `-o`, the HTML is
written beside the Markdown file with an `.html` extension. The output includes Mote's
styling, syntax highlighting, working light/dark theme control, and latin font subsets as
data URLs. It has no live reload, search, home navigation, modification byline, or copy
controls. Documents without Mermaid blocks have no diagram runtime or network dependency.
Documents with Mermaid blocks load Mermaid 12.3.0 from jsDelivr when a diagram approaches
the viewport, rather than embedding the Mermaid bundle. This requires network access; if
the CDN is unavailable, the fenced diagram source remains visible and a warning is logged.

Add `--mmdr` to render diagrams to SVG while writing the file:

```bash
mote render path/to/file.md -o /tmp/note.html --mmdr
```

The output contains deterministic light and dark SVGs for every valid diagram, switches
them with CSS alone, and needs no diagram JavaScript or network access. A diagram that
fails to render keeps its fenced source without affecting the rest of the document.
Add `?mmdr=true` to a live note URL to use the same server-side renderer there.

The favicon remains `/favicon.png?v=2`, so a static host should serve that file at its root.
When served over HTTP(S), the theme choice persists in Mote's existing `mote-theme` cookie.

## Getting a link
`mote link path/to/file.md`

Starts Mote if needed and prints the localhost URL plus any matching Tailscale Serve
HTTP/HTTPS URLs, without opening a browser. Paths may be absolute or relative to the
current directory. Tailscale links are discovered with `tailscale serve status --json`;
the command does not change Serve configuration. If Tailscale is unavailable or no
route proxies Mote's configured port, it prints the localhost URL with a diagnostic.
The host must remain running and connected for other tailnet devices to view the file.

## Stopping Mote
* `mote stop`

## URL Schema
Files in `motes_dir` -> `http://localhost:${site_port}/filename`  
Files in other source directories and files elsewhere on disk -> `http://localhost:${site_port}/p/full%2Fpath%2Fto%2Ffile.md`
