import mermaid from 'mermaid'

// Mermaid auto-runs on DOMContentLoaded by default. Disable that here so this
// runtime decides when diagrams render, and mmdr pages never run Mermaid at all.
mermaid.initialize({ startOnLoad: false })

const THEME_VARIABLES = {
	'dark': {
		'fontFamily': '"Jetbrains Mono", monospace',
		'fontSize': '18px',
		'background': '#22262C',
		'mainBkg': '#282C34',
		'primaryBorderColor': '#9AA2B1',
		'actorBorder': '#9AA2B1',
		'edgeLabelBackground': '#424856'
	},
	'light': {
		'fontFamily': '"Jetbrains Mono", monospace',
		'fontSize': '18px'
	}
}

function _initialize() {
	const theme = document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'

	console.log(`Initializing mermaid with ${theme} theme`)
	mermaid.initialize(
		{
			startOnLoad: false,
			theme,
			themeVariables: THEME_VARIABLES[theme]
		}
	)
}

async function _onContentChange() {
	// re processes all mermaid code blocks; the freshly fetched markup has no
	// `data-processed` attribute, so every diagram is rendered again
	_initialize()
	try {
		await mermaid.run({ querySelector: '.mermaid' })
	} catch (error) {
		console.error('Mermaid failed to render', error)
	}
}

let diagrams = {
	initialize: _initialize,
	onContentChange: _onContentChange
}

// mmdr-rendered diagrams are complete SVGs in the markup; the browser runtime
// must not touch them and must not re-fetch the note to change themes.
function hasServerRenderedMermaid() {
	return document.querySelector('.mmdr-diagram') !== null
}

document.addEventListener("DOMContentLoaded", function() {
	console.log("DOMContentLoaded")

	const wsUrl = new URL('/ws', window.location.href) // keep "/ws" in sync with server.js
	wsUrl.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
	wsUrl.searchParams.set('path', window.location.pathname)
	// Keep the page's rendering flag so live updates use the same Mermaid path.
	if (new URLSearchParams(window.location.search).get('mmdr') === 'true') {
		wsUrl.searchParams.set('mmdr', 'true')
	}
	const ws = new WebSocket(wsUrl)
	ws.onopen = () => {
		console.log("Connected")
	}

	ws.onmessage = (msg) => {
		const payload = JSON.parse(msg.data)

		console.log('message', payload.type);
		if (payload.type === 'update') {
			const contentDiv = document.querySelector('.content')

			// record scrollTop to restore after diagrams are processed
			let scrollTop = document.documentElement.scrollTop
			let scrollHeight = document.documentElement.scrollHeight
			const windowHeight = window.innerHeight
			let isAtEnd = false
			if (scrollTop + windowHeight === scrollHeight) {
				isAtEnd = true
			}

			contentDiv.innerHTML = payload.data.content
      document.title = payload.data.title
			if (!hasServerRenderedMermaid()) diagrams.onContentChange()

			// restore the scroll position of the document after content changes
			// normally we don't have to do this, but since the mermaid diagrams
			// are processed and swapped(code -> svg) on the browser, there is
			// that occurs after scrolling past one or more diagrams
			if (isAtEnd) {
				// stay at the end of scroll
				// for this we need to wait for the diagrams to be rendered
				setTimeout(() => {
					document.documentElement.scrollTop = document.documentElement.scrollHeight - windowHeight
				})
			} else {
				// stay at the previous scroll top
				document.documentElement.scrollTop = scrollTop
			}
		} else if (payload.type === 'error') {
			console.error(payload.data.message)
		}
	}

	if (!hasServerRenderedMermaid()) diagrams.onContentChange()

	/*
* Refetching markdown content to re-render mermaid diagrams in the new theme
* Hacky, but works 🤷
*/
	function onThemeChange() {
		// The server-rendered light/dark copies switch with CSS alone.
		if (hasServerRenderedMermaid()) return
		ws.send(JSON.stringify({type: 'theme-changed'}))
	}

	// theme-runtime.js dispatches this after updating <html data-theme>.
	document.addEventListener('mote:themechange', onThemeChange)
})
