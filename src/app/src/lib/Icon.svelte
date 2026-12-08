<script lang="ts" module>
  // De tekeningen staan in icons.ts, zodat ook gewone .ts-bestanden de namen kennen.
  export type { IconName } from "./icons.ts";
</script>

<script lang="ts">
  import { ICONS, type IconName } from "./icons.ts";

  let { name, size = 16, filled = false }: { name: IconName; size?: number; filled?: boolean } = $props();
</script>

<svg
  viewBox="0 0 24 24"
  width={size}
  height={size}
  fill={filled ? "currentColor" : "none"}
  stroke="currentColor"
  stroke-width="1.75"
  stroke-linecap="round"
  stroke-linejoin="round"
  aria-hidden="true"
>
  {#each ICONS[name] as d, index (index)}
    <path {d} />
  {/each}
</svg>
