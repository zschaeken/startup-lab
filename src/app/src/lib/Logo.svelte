<script lang="ts">
  // Het logo als SVG in de code: scherp op elke grootte en geen apart bestand om te laden.
  // Zelfde tekening als src-tauri/icons/logo.svg (het app-icoon).
  let { size = 16 }: { size?: number } = $props();
</script>

<svg width={size} height={size} viewBox="0 0 1024 1024" aria-hidden="true">
  <defs>
    <linearGradient id="blok-tile" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#5b5bf0" />
      <stop offset="1" stop-color="#0a84ff" />
    </linearGradient>
  </defs>
  <rect x="64" y="64" width="896" height="896" rx="200" fill="url(#blok-tile)" />
  <rect x="272" y="272" width="212" height="300" rx="56" fill="#fff" />
  <rect x="272" y="604" width="212" height="148" rx="56" fill="#fff" fill-opacity="0.55" />
  <rect x="540" y="272" width="212" height="148" rx="56" fill="#ffb020" />
  <rect x="540" y="452" width="212" height="300" rx="56" fill="#fff" />
</svg>
