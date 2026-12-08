<script lang="ts">
  // Het logo als SVG in de code: scherp op elke grootte en geen apart bestand om te laden.
  // Een strook papier die een keer gevouwen het cijfer 1 wordt (beslissing 0009).
  // Zelfde tekening als src-tauri/icons/logo.svg (het app-icoon).
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
  <defs>
    <linearGradient id="logo-tile" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#2a2c36" />
      <stop offset="1" stop-color="#101116" />
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#logo-tile)" />
  <polygon points="505,210 590,245 590,800 505,800" fill="#ffd451" />
  <polygon points="590,245 675,280 675,800 590,800" fill="#ffab1f" />
  <polygon points="505,210 590,245 395,440 335,380" fill="#ff8a1f" />
  <polygon points="590,245 675,280 455,500 395,440" fill="#ec5a0e" />
</svg>
