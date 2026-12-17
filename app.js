// Header scroll polish & mobile menu
const header = document.getElementById('siteHeader')
const menuToggle = document.getElementById('menuToggle')
const mobileNav = document.getElementById('mobileNav')

window.addEventListener(
  'scroll',
  () => {
    header.classList.toggle('is-scrolled', window.scrollY > 18)
  },
  { passive: true },
)

menuToggle?.addEventListener('click', () => {
  const next = mobileNav.hidden
  mobileNav.hidden = !next
  menuToggle.setAttribute('aria-expanded', String(next))
})

mobileNav?.querySelectorAll('a').forEach((a) => {
  a.addEventListener('click', () => {
    mobileNav.hidden = true
    menuToggle.setAttribute('aria-expanded', 'false')
  })
})

// Scroll reveal
const reveals = document.querySelectorAll('.reveal')
if ('IntersectionObserver' in window) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) {
        if (e.isIntersecting) {
          e.target.classList.add('is-visible')
          io.unobserve(e.target)
        }
      }
    },
    { threshold: 0.08, rootMargin: '0px 0px -30px 0px' },
  )
  reveals.forEach((el) => io.observe(el))
} else {
  reveals.forEach((el) => el.classList.add('is-visible'))
}

// Mouse-follow subtle spotlight on bento cards
document.querySelectorAll('.bento-card').forEach((card) => {
  card.addEventListener('pointermove', (ev) => {
    const r = card.getBoundingClientRect()
    card.style.setProperty('--mx', `${ev.clientX - r.left}px`)
    card.style.setProperty('--my', `${ev.clientY - r.top}px`)
  })
})

// =========================================================================
// Interactive Hero Browser Preview
// =========================================================================
const TAB_URLS = {
  newtab: 'onyz://newtab',
  shields: 'onyz://settings/shields',
  about: 'onyz://version',
}

const bwUrl = document.getElementById('bwUrl')
const tabs = document.querySelectorAll('.bw-tab')
const panes = document.querySelectorAll('.bw-pane')

tabs.forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.tab
    tabs.forEach((t) => {
      const active = t === btn
      t.classList.toggle('is-active', active)
      t.setAttribute('aria-selected', String(active))
    })
    panes.forEach((p) => p.classList.toggle('is-active', p.dataset.pane === key))
    if (bwUrl && TAB_URLS[key]) bwUrl.textContent = TAB_URLS[key]
  })
})

// Live clock inside NTP
const ntpClock = document.getElementById('ntpClock')
function updateClock() {
  if (!ntpClock) return
  const now = new Date()
  const hh = String(now.getHours()).padStart(2, '0')
  const mm = String(now.getMinutes()).padStart(2, '0')
  ntpClock.textContent = `${hh}:${mm}`
}
updateClock()
setInterval(updateClock, 15000)

// Interactive Shields toggle
const shieldsToggle = document.getElementById('shieldsToggle')
const shieldsChipLabel = document.getElementById('shieldsChipLabel')
const shieldsCount = document.getElementById('shieldsCount')
const ntpStats = document.getElementById('ntpStats')
const spStatusText = document.getElementById('spStatusText')
const shieldOpts = document.querySelectorAll('[data-shield-opt]')
let shieldsUp = true

function syncShieldsUI() {
  shieldsToggle?.classList.toggle('is-up', shieldsUp)
  shieldsToggle?.setAttribute('aria-pressed', String(shieldsUp))
  if (shieldsChipLabel) shieldsChipLabel.textContent = shieldsUp ? 'Shields UP' : 'Shields DOWN'
  if (shieldsCount) shieldsCount.style.opacity = shieldsUp ? '1' : '0.4'
  ntpStats?.classList.toggle('is-paused', !shieldsUp)
  const enabledCount = [...shieldOpts].filter((i) => i.checked).length
  if (spStatusText) {
    spStatusText.textContent = shieldsUp
      ? `${enabledCount} of ${shieldOpts.length} defenses active for all browsing sessions.`
      : 'Shields are paused in this preview. Click the badge above to re-enable.'
  }
}

shieldsToggle?.addEventListener('click', () => {
  shieldsUp = !shieldsUp
  syncShieldsUI()
})

shieldOpts.forEach((input) => {
  input.addEventListener('change', () => {
    const anyOn = [...shieldOpts].some((i) => i.checked)
    if (!anyOn) shieldsUp = false
    else if (!shieldsUp) shieldsUp = true
    syncShieldsUI()
  })
})

// NTP preview search
const ntpSearchForm = document.getElementById('ntpSearchForm')
const ntpSearchInput = document.getElementById('ntpSearchInput')
const ntpSearchNote = document.getElementById('ntpSearchNote')
ntpSearchForm?.addEventListener('submit', (ev) => {
  ev.preventDefault()
  const q = ntpSearchInput.value.trim()
  if (!q) return
  ntpSearchNote.textContent = `Preview mode — in Onyz Browser this opens a private search for "${q}".`
  ntpSearchInput.value = ''
})

// =========================================================================
// Dark Windows Installer Interactive Walkthrough
// =========================================================================
const SCREENS = {
  welcome: {
    src: './assets/installer/installer-welcome.png',
    alt: 'Onyz Browser dark Windows installer — Welcome screen',
    caption:
      '<strong>Welcome screen:</strong> Displays your Onyz emblem pedestal, target user-profile path (no UAC admin prompt), and auto-detects any local <code class="inline-code">OnyzBrowser-*.zip</code> placed beside the executable.',
  },
  customize: {
    src: './assets/installer/installer-customize.png',
    alt: 'Onyz Browser dark Windows installer — Customize screen',
    caption:
      '<strong>Customize screen:</strong> Choose a custom install directory via Windows Browse, pick a local compiled ZIP package, and toggle Desktop shortcut, Start Menu shortcut, uninstaller registration, and auto-launch.',
  },
  installing: {
    src: './assets/installer/installer-installing.png',
    alt: 'Onyz Browser dark Windows installer — Installing progress screen',
    caption:
      '<strong>Installing screen:</strong> Streams the archive with live progress across 4 milestones (Fetch, Verify, Extract, Finish), verifies SHA-256, and blocks ZipSlip traversal paths before writing files.',
  },
  complete: {
    src: './assets/installer/installer-complete.png',
    alt: 'Onyz Browser dark Windows installer — Complete screen',
    caption:
      '<strong>Complete screen:</strong> Confirms installation, copies itself as <code class="inline-code">UninstallOnyz.exe</code>, registers in Windows Settings → Apps, and offers one-click launch.',
  },
  error: {
    src: './assets/installer/installer-error.png',
    alt: 'Onyz Browser dark Windows installer — Offline recovery screen',
    caption:
      '<strong>Offline recovery screen:</strong> If a release archive is unavailable or you are offline, cleanly prompts you to browse for a local <code class="inline-code">OnyzBrowser-1.0.0-win64.zip</code> or retry.',
  },
  uninstall: {
    src: './assets/installer/installer-uninstall.png',
    alt: 'Onyz Browser dark Windows installer — Uninstall screen',
    caption:
      '<strong>Uninstall screen:</strong> Triggered from Windows Settings → Apps or <code class="inline-code">--uninstall</code>. Removes binaries, shortcuts, and registry keys while keeping your browsing profile safe.',
  },
}

// Preload installer frames
Object.values(SCREENS).forEach((s) => {
  const img = new Image()
  img.src = s.src
})

const stepBtns = document.querySelectorAll('.step-btn')
const previewImg = document.getElementById('installerPreviewImg')
const previewCaption = document.getElementById('installerCaption')
const playTourBtn = document.getElementById('playTourBtn')
const playTourLabel = document.getElementById('playTourLabel')
let tourTimer = null
const TOUR_ORDER = ['welcome', 'customize', 'installing', 'complete']

function setInstallerScreen(key) {
  const data = SCREENS[key]
  if (!data || !previewImg) return
  stepBtns.forEach((b) => {
    const active = b.dataset.screen === key
    b.classList.toggle('is-active', active)
    b.setAttribute('aria-selected', String(active))
  })
  previewImg.classList.add('is-swapping')
  setTimeout(() => {
    previewImg.src = data.src
    previewImg.alt = data.alt
    if (previewCaption) previewCaption.innerHTML = data.caption
    previewImg.classList.remove('is-swapping')
  }, 110)
}

function stopTour() {
  if (tourTimer) {
    clearInterval(tourTimer)
    tourTimer = null
  }
  if (playTourLabel) playTourLabel.textContent = 'Play walkthrough'
}

stepBtns.forEach((btn) => {
  btn.addEventListener('click', () => {
    stopTour()
    setInstallerScreen(btn.dataset.screen)
  })
})

playTourBtn?.addEventListener('click', () => {
  if (tourTimer) {
    stopTour()
    return
  }
  let idx = 0
  setInstallerScreen(TOUR_ORDER[idx])
  if (playTourLabel) playTourLabel.textContent = 'Stop walkthrough'
  tourTimer = setInterval(() => {
    idx++
    if (idx >= TOUR_ORDER.length) {
      stopTour()
      return
    }
    setInstallerScreen(TOUR_ORDER[idx])
  }, 1900)
})

// =========================================================================
// Build Terminal Tabs & Copy
// =========================================================================
const SNIPPETS = {
  build: {
    raw: `# 1. Clone Onyz Browser fork & sync brave-core v1.103.48 + Chromium 160
git clone https://github.com/OnyzStudio/onyz-browser.git
cd onyz-browser
npm run onyz:init

# 2. Apply Onyz overlay (74 assets), GUIDs, strings & args.gn
npm run onyz:rebrand:all-locales

# 3. Compile Windows x64 Release build
cd workspace\\src\\brave
pnpm run build -- Release --target_arch=x64

# 4. Package ZIP + rebuild stamped OnyzBrowserSetup.exe
cd ..\\..\\..
.\\scripts\\package-release.ps1`,
    html: `<span class="tok-comment"># 1. Clone Onyz Browser fork &amp; sync brave-core v1.103.48 + Chromium 160</span>
<span class="tok-cmd">git clone</span> <span class="tok-str">https://github.com/OnyzStudio/onyz-browser.git</span>
<span class="tok-cmd">cd</span> onyz-browser
<span class="tok-cmd">npm run</span> onyz:init

<span class="tok-comment"># 2. Apply Onyz overlay (74 assets), GUIDs, strings &amp; args.gn</span>
<span class="tok-cmd">npm run</span> onyz:rebrand:all-locales

<span class="tok-comment"># 3. Compile Windows x64 Release build</span>
<span class="tok-cmd">cd</span> workspace\\src\\brave
<span class="tok-cmd">pnpm run</span> build -- Release --target_arch=x64

<span class="tok-comment"># 4. Package ZIP + rebuild stamped OnyzBrowserSetup.exe</span>
<span class="tok-cmd">cd</span> ..\\..\\..
<span class="tok-cmd">.\\scripts\\package-release.ps1</span>`,
  },
  cli: {
    raw: `# Standard dark GUI (downloads configured release or local ZIP)
.\\OnyzBrowserSetup.exe

# Install from a specific local compiled archive
.\\OnyzBrowserSetup.exe --offline .\\OnyzBrowser-1.0.0-win64.zip

# Silent headless install to a custom folder
.\\OnyzBrowserSetup.exe --silent --offline .\\OnyzBrowser-1.0.0-win64.zip --install-dir "D:\\Apps\\Onyz"

# Cleanly remove Onyz Browser (keeps User Data)
.\\OnyzBrowserSetup.exe --uninstall`,
    html: `<span class="tok-comment"># Standard dark GUI (downloads configured release or local ZIP)</span>
<span class="tok-cmd">.\\OnyzBrowserSetup.exe</span>

<span class="tok-comment"># Install from a specific local compiled archive</span>
<span class="tok-cmd">.\\OnyzBrowserSetup.exe</span> --offline .\\OnyzBrowser-1.0.0-win64.zip

<span class="tok-comment"># Silent headless install to a custom folder</span>
<span class="tok-cmd">.\\OnyzBrowserSetup.exe</span> --silent --offline .\\OnyzBrowser-1.0.0-win64.zip \\
  --install-dir <span class="tok-str">"D:\\Apps\\Onyz"</span>

<span class="tok-comment"># Cleanly remove Onyz Browser (keeps User Data)</span>
<span class="tok-cmd">.\\OnyzBrowserSetup.exe</span> --uninstall`,
  },
  stamp: {
    raw: `# Point the dark installer at your own GitHub Release & SHA-256
RELEASE_URL="https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowser-1.0.0-win64.zip" \\
EXPECTED_SHA256="32011702b6a260531ba53b2d549d4152f66293bede85a60fd5825cea2e94a681" \\
npm run onyz:installer

# Verify installer integrity on Windows PowerShell
Get-FileHash .\\OnyzBrowserSetup.exe -Algorithm SHA256`,
    html: `<span class="tok-comment"># Point the dark installer at your own GitHub Release &amp; SHA-256</span>
RELEASE_URL=<span class="tok-str">"https://github.com/OnyzStudio/onyz-browser/releases/download/v1.0.0/OnyzBrowser-1.0.0-win64.zip"</span> \\
EXPECTED_SHA256=<span class="tok-str">"32011702b6a260531ba53b2d549d4152f66293bede85a60fd5825cea2e94a681"</span> \\
<span class="tok-cmd">npm run</span> onyz:installer

<span class="tok-comment"># Verify installer integrity on Windows PowerShell</span>
<span class="tok-cmd">Get-FileHash</span> .\\OnyzBrowserSetup.exe -Algorithm SHA256`,
  },
}

const termCode = document.getElementById('termCode')
const termTabs = document.querySelectorAll('.term-tab')
const copyCodeBtn = document.getElementById('copyCodeBtn')
const copyCodeLabel = document.getElementById('copyCodeLabel')
let activeSnippet = 'build'

function renderSnippet(key) {
  activeSnippet = key
  termTabs.forEach((t) => t.classList.toggle('is-active', t.dataset.code === key))
  if (termCode && SNIPPETS[key]) termCode.innerHTML = SNIPPETS[key].html
}
renderSnippet('build')

termTabs.forEach((t) => t.addEventListener('click', () => renderSnippet(t.dataset.code)))

copyCodeBtn?.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(SNIPPETS[activeSnippet].raw)
    copyCodeLabel.textContent = 'Copied!'
    setTimeout(() => (copyCodeLabel.textContent = 'Copy'), 1600)
  } catch {
    copyCodeLabel.textContent = 'Press Ctrl+C'
  }
})

// SHA-256 copy buttons
document.querySelectorAll('.hash-copy').forEach((btn) => {
  btn.addEventListener('click', async () => {
    const val = btn.dataset.copy
    try {
      await navigator.clipboard.writeText(val)
      btn.textContent = 'Copied'
      setTimeout(() => (btn.textContent = 'Copy'), 1600)
    } catch {
      btn.textContent = 'Error'
    }
  })
})

// Download toast notification
const toast = document.getElementById('downloadToast')
const toastTitle = document.getElementById('toastTitle')
const toastSub = document.getElementById('toastSub')
const toastClose = document.getElementById('toastClose')
let toastTimer = null

document.querySelectorAll('[data-download-trigger]').forEach((el) => {
  el.addEventListener('click', () => {
    const kind = el.dataset.downloadTrigger
    if (kind === 'source') {
      toastTitle.textContent = 'Downloading Onyz-Browser-Source-Kit.zip (7.81 MB)'
      toastSub.textContent = 'Includes desktop-app/ source, Brave Core v1.103.48 fork, 74 brand assets, and Go/NSIS installer sources.'
    } else if (kind === 'offline') {
      toastTitle.textContent = 'Downloading OnyzBrowser-1.0.0-win64.zip (151.37 MB)'
      toastSub.textContent = 'Extract to run onyz.exe directly, or pass to OnyzBrowserSetup.exe --offline.'
    } else {
      toastTitle.textContent = 'Downloading OnyzBrowserSetup.exe (6.93 MB)'
      toastSub.textContent = 'Installs Onyz Desktop Edition (151.37 MB, SHA-256 verified). Unsigned builds may show SmartScreen → More info → Run anyway.'
    }
    toast.hidden = false
    clearTimeout(toastTimer)
    toastTimer = setTimeout(() => (toast.hidden = true), 7500)
  })
})

toastClose?.addEventListener('click', () => {
  toast.hidden = true
  clearTimeout(toastTimer)
})

// =========================================================================
// Sync latest GitHub Release metadata (graceful no-op when offline/limited)
// =========================================================================
async function syncLatestRelease() {
  try {
    const res = await fetch('https://api.github.com/repos/OnyzStudio/onyz-browser/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
    })
    if (!res.ok) return
    const rel = await res.json()
    if (!rel?.tag_name || !Array.isArray(rel.assets)) return

    const tag = rel.tag_name
    const pill = document.getElementById('releasePill')
    const pillVer = document.getElementById('releasePillVer')
    const notesLink = document.getElementById('releaseNotesLink')
    if (pill && rel.html_url) pill.href = rel.html_url
    if (pillVer) pillVer.textContent = tag
    if (notesLink && rel.html_url) {
      notesLink.href = rel.html_url
      notesLink.innerHTML = `<strong>GitHub Release ${tag.replace(/[<>&]/g, '')} ↗</strong>`
    }

    const byName = new Map(rel.assets.map((a) => [a.name, a]))
    document.querySelectorAll('[data-asset]').forEach((el) => {
      const asset = byName.get(el.dataset.asset)
      if (asset?.browser_download_url) el.href = asset.browser_download_url
    })
    document.querySelectorAll('[data-asset-size]').forEach((el) => {
      const asset = byName.get(el.dataset.assetSize)
      if (typeof asset?.size === 'number' && asset.size > 0) {
        el.textContent = `${(asset.size / (1024 * 1024)).toFixed(2)} MB`
      }
    })
  } catch {
    // Keep bundled v1.0.0 metadata silently
  }
}
syncLatestRelease()
